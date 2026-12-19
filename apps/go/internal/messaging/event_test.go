package messaging

import (
	"os"
	"path/filepath"
	"testing"
)

func TestGoldenContract(t *testing.T) {
	root := "../../../../contracts"
	schema, err := LoadSchema(filepath.Join(root, "schemas/event.json"))
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"order-created", "order-created-additive", "order-created-invalid"} {
		t.Run(name, func(t *testing.T) {
			raw, err := os.ReadFile(filepath.Join(root, "fixtures", name+".json"))
			if err != nil {
				t.Fatal(err)
			}
			event, err := Decode(schema, raw)
			if name == "order-created-invalid" {
				if err == nil {
					t.Fatal("invalid event accepted")
				}
			} else if err != nil || event.Type != "order.created.v1" {
				t.Fatalf("unexpected result: %v", err)
			}
		})
	}
	if _, err := Decode(schema, make([]byte, 65537)); err == nil {
		t.Fatal("oversize accepted")
	}
}
