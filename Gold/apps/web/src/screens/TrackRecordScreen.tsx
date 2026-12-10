import { ScrollMain, TabHeader } from '../components/ui';

export default function TrackRecordScreen() {
  return (
    <>
      <TabHeader title="سجل الأداء" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
