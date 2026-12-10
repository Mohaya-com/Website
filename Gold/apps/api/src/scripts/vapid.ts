/**
 * اختياري: في الوضع الحي يولّد الخادم مفاتيح VAPID تلقائياً ويحفظها في القاعدة.
 * استخدم هذا الأمر إن أردت مفاتيح ثابتة في البيئة بدلاً منها، وانسخ الناتج إلى ملف .env (لا تضعه في المستودع):
 *   pnpm --filter @meyar/api vapid
 */
import { generateVAPIDKeys } from 'web-push';

const k = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${k.privateKey}`);
console.log('VAPID_SUBJECT=mailto:you@your-domain');
