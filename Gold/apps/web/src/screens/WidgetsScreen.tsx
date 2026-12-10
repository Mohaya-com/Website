import { ScrollMain, TabHeader } from '../components/ui';

export default function WidgetsScreen() {
  return (
    <>
      <TabHeader title="الودجت" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
