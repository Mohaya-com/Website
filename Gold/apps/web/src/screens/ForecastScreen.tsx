import { ScrollMain, TabHeader } from '../components/ui';

export default function ForecastScreen() {
  return (
    <>
      <TabHeader title="التنبؤ والإشارة" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
