import { ScrollMain, TabHeader } from '../components/ui';

export default function StocksScreen() {
  return (
    <>
      <TabHeader title="الأسهم" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
