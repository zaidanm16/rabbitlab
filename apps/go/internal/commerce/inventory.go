package commerce

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
	"rabbitlab/workers/internal/messaging"
)

func Inventory(ctx context.Context, tx pgx.Tx, input messaging.Event) error {
	// Serialize all competing facts for this order, including facts received before reservation.
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", input.Subject); err != nil {
		return err
	}
	switch input.Type {
	case "order.created.v1":
		if err := reserve(ctx, tx, input); err != nil {
			return err
		}
	case "payment.captured.v1", "payment.declined.v1":
		outcome := strings.TrimSuffix(strings.TrimPrefix(input.Type, "payment."), ".v1")
		result, err := tx.Exec(ctx, "INSERT INTO payment_facts(order_id,outcome,event) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", input.Subject, outcome, input)
		if err != nil {
			return err
		}
		if result.RowsAffected() == 0 {
			var existing string
			if err := tx.QueryRow(ctx, "SELECT outcome FROM payment_facts WHERE order_id=$1", input.Subject).Scan(&existing); err != nil {
				return err
			}
			if existing != outcome {
				return conflict(ctx, tx, input)
			}
		}
	}
	return settle(ctx, tx, input.Subject)
}

func reserve(ctx context.Context, tx pgx.Tx, input messaging.Event) error {
	items := slices.Clone(input.Data.Items)
	slices.SortFunc(items, func(a, b messaging.Item) int { return strings.Compare(a.SKU, b.SKU) })
	result, err := tx.Exec(ctx, "INSERT INTO reservations(order_id,status,items) VALUES($1,'RESERVED',$2) ON CONFLICT DO NOTHING", input.Subject, items)
	if err != nil || result.RowsAffected() == 0 {
		return err
	}
	available := true
	for idx, item := range items {
		if idx > 0 && items[idx-1].SKU == item.SKU {
			return errors.New("reservation contains duplicate sku")
		}
		var count int
		err := tx.QueryRow(ctx, "SELECT on_hand-reserved FROM stock WHERE sku=$1 FOR UPDATE", item.SKU).Scan(&count)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if errors.Is(err, pgx.ErrNoRows) || count < item.Quantity {
			available = false
		}
	}
	if !available {
		if _, err := tx.Exec(ctx, "UPDATE reservations SET status='REJECTED' WHERE order_id=$1", input.Subject); err != nil {
			return err
		}
		return messaging.Enqueue(ctx, tx, messaging.NewInventoryEvent("inventory.rejected.v1", input, messaging.Data{}))
	}
	if err := changeStock(ctx, tx, input.Subject, "RESERVED", items, 0, 1); err != nil {
		return err
	}
	return messaging.Enqueue(ctx, tx, messaging.NewInventoryEvent("inventory.reserved.v1", input, input.Data))
}

func conflict(ctx context.Context, tx pgx.Tx, input messaging.Event) error {
	_, err := tx.Exec(ctx, "INSERT INTO inventory_conflicts(order_id,event_id,event_type) VALUES($1,$2,$3) ON CONFLICT DO NOTHING", input.Subject, input.ID, input.Type)
	return err
}
func settle(ctx context.Context, tx pgx.Tx, order string) error {
	var status, outcome string
	var body, raw []byte
	err := tx.QueryRow(ctx, `SELECT r.status,r.items,p.outcome,p.event FROM reservations r JOIN payment_facts p USING(order_id) WHERE r.order_id=$1`, order).
		Scan(&status, &raw, &outcome, &body)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var cause messaging.Event
	if err = json.Unmarshal(body, &cause); err != nil {
		return err
	}
	if status == "REJECTED" {
		return conflict(ctx, tx, cause)
	}
	if status != "RESERVED" {
		return nil
	}
	var items []messaging.Item
	if err = json.Unmarshal(raw, &items); err != nil {
		return err
	}
	next, delta, kind := "RELEASED", 0, "inventory.released.v1"
	if outcome == "captured" {
		next, delta, kind = "COMMITTED", -1, "inventory.committed.v1"
	}
	if err = changeStock(ctx, tx, order, next, items, delta, -1); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, "UPDATE reservations SET status=$2 WHERE order_id=$1", order, next); err != nil {
		return err
	}
	return messaging.Enqueue(ctx, tx, messaging.NewInventoryEvent(kind, cause, messaging.Data{}))
}
func changeStock(ctx context.Context, tx pgx.Tx, order, op string, items []messaging.Item, onHand, reserved int) error {
	for _, item := range items {
		physical, held := onHand*item.Quantity, reserved*item.Quantity
		if _, err := tx.Exec(ctx, "UPDATE stock SET on_hand=on_hand+$2,reserved=reserved+$3 WHERE sku=$1", item.SKU, physical, held); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "INSERT INTO stock_ledger(order_id,sku,operation,delta_on_hand,delta_reserved) VALUES($1,$2,$3,$4,$5)", order, item.SKU, op, physical, held); err != nil {
			return err
		}
	}
	return nil
}

func Audit(ctx context.Context, tx pgx.Tx, input messaging.Event) error {
	_, err := tx.Exec(ctx, `INSERT INTO audit_events(source,event_id,order_id,event_type,causation_id,traceparent,occurred_at)
   VALUES($1,$2,$3,$4,NULLIF($5,'')::uuid,NULLIF($6,''),$7) ON CONFLICT DO NOTHING`,
		input.Source, input.ID, input.Subject, input.Type, input.Causation, input.Traceparent, input.Time)
	return err
}
