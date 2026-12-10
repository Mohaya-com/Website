import { Link } from 'react-router';
import { ScrollMain, TabHeader } from '../components/ui';

export default function NotFoundScreen() {
  return (
    <>
      <TabHeader title="الصفحة غير موجودة" />
      <ScrollMain>
        <p className="m-0 text-sm text-muted">الرابط الذي فتحته غير موجود في معيار.</p>
        <Link to="/" className="mt-4 inline-flex h-11 items-center rounded-[13px] bg-gold px-5 text-sm font-bold text-bg hover:text-bg">
          العودة إلى الأسعار
        </Link>
      </ScrollMain>
    </>
  );
}
