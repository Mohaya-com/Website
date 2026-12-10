import { ScrollMain, TabHeader } from '../components/ui';

export default function PortfolioScreen() {
  return (
    <>
      <TabHeader title="المحفظة" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
