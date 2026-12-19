import {database,required} from './config.ts';
import {metrics} from "./metrics.ts";
import {consume,relay} from './messaging.ts';
import {runOrder,orderFact} from './order.ts';
import {runNotification,notificationFact,deliverJobs} from './notification.ts';

const db = database();
const role=required('ROLE');
metrics(db,role);
switch (role) {
  case 'order-api': await runOrder(db); break;
  case 'order-worker': await consume(db,'order',orderFact); await db.end(); break;
  case 'order-relay': await relay(db); await db.end(); break;
  case 'notification-api': await runNotification(db); break;
  case 'notification-worker':
    await Promise.all([consume(db,'notification',notificationFact),deliverJobs(db),relay(db)]);
    await db.end(); break;
  default: throw new Error('ROLE unknown');
}
