/** معرّف جهاز مجهول يُحفظ محلياً ويُرسل مع كل طلب (بدل الحسابات). */
const KEY = 'meyar.device';

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'd-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function deviceId(): string {
  try {
    let v = localStorage.getItem(KEY);
    if (!v) {
      v = makeId();
      localStorage.setItem(KEY, v);
    }
    return v;
  } catch {
    return 'ephemeral-' + makeId();
  }
}
