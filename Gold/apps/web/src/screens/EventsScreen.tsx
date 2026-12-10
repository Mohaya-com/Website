import { ScrollMain, TabHeader } from '../components/ui';

export default function EventsScreen() {
  return (
    <>
      <TabHeader title="تقويم الأحداث" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
