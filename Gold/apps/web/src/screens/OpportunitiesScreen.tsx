import { ScrollMain, TabHeader } from '../components/ui';

export default function OpportunitiesScreen() {
  return (
    <>
      <TabHeader title="الفرص" />
      <ScrollMain>
        <p className="text-sm text-muted">قيد التحويل</p>
      </ScrollMain>
    </>
  );
}
