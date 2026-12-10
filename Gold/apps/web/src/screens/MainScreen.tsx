import { ScrollMain, TabHeader } from '../components/ui';

export default function MainScreen() {
  return (
    <>
      <TabHeader title="الأسعار" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
