/**
 * يولّد مفتاحي VAPID لإشعارات Web Push. انسخ الناتج إلى ملف .env في جذر المشروع (لا تضعه في المستودع):
 *   pnpm --filter @meyar/api vapid
 */
import { generateVAPIDKeys } from 'web-push';

const k = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${k.privateKey}`);
console.log('VAPID_SUBJECT=mailto:you@your-domain');
