/** قناة داخلية لإيصال الإشعارات الجديدة إلى اتصالات SSE المفتوحة لكل جهاز. */
import { EventEmitter } from 'node:events';

export interface NotificationEvent {
  id: string;
  kind: string;
  title: string;
  body: string;
  url: string | null;
  createdAt: string;
}

const bus = new EventEmitter();
bus.setMaxListeners(10000);

export const notifyBus = {
  emit(deviceId: string, n: NotificationEvent) {
    bus.emit(deviceId, n);
  },
  on(deviceId: string, cb: (n: NotificationEvent) => void) {
    bus.on(deviceId, cb);
    return () => bus.off(deviceId, cb);
  },
};
