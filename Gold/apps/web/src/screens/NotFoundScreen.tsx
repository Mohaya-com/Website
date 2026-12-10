import { ScrollMain, TabHeader } from '../components/ui';

export default function NotFoundScreen() {
  return (
    <>
      <TabHeader title="الصفحة غير موجودة" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
