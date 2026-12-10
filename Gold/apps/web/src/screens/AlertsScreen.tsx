import { ScrollMain, TabHeader } from '../components/ui';

export default function AlertsScreen() {
  return (
    <>
      <TabHeader title="التنبيهات" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
