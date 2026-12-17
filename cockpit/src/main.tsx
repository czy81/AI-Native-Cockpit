import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import StaffApp from './StaffPage';
import { boot, useStore } from './store';
import { BrandMark } from './ui';
import { startEffects } from './effects';
import { startTheme } from './theme';

startTheme();
startEffects();

// 网址带 /staff（在线版用 #staff、?staff）＝员工上报页，其余都是驾驶舱
const isStaff = () => {
  const seg = location.pathname.split('/').filter(Boolean).pop();
  return seg === 'staff' || location.hash.includes('staff') || location.search.includes('staff');
};

// 公司名在设置里能改：记一份在本机，下次打开「正在连接…」时也显示新名字
const BRAND_KEY = 'brand';
const savedBrand = () => { try { return localStorage.getItem(BRAND_KEY) || 'JUWON OS'; } catch { return 'JUWON OS'; } };

function Root() {
  const [staff, setStaff] = useState(isStaff);
  const booting = useStore((s) => s.booting);
  const crew = useStore((s) => s.crew);
  const brand = useStore((s) => s.company.name);
  // 连上以后才用后台给的名字（连上之前 store 里是演示数据的默认名）
  useEffect(() => {
    if (booting || !brand) return;
    document.title = `${brand} · AI Native 驾驶舱`;
    try { localStorage.setItem(BRAND_KEY, brand); } catch { /* 隐私模式存不了就算了 */ }
  }, [brand, booting]);
  // 在线版在 claude.ai 的框里，页面之间靠 #staff / #board 切换
  useEffect(() => { const f = () => setStaff(isStaff()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { let stop: (() => void) | undefined; boot().then((f) => { stop = f; }); return () => stop?.(); }, []);

  if (booting) {
    return (
      <div className="login"><div className="login-card">
        <div className="login-top"><BrandMark /><div><div className="brand-name">{savedBrand()}</div><div className="brand-sub">正在连接…</div></div></div>
      </div></div>
    );
  }
  // 在线版里不是创始人那一边的人：只有现场上报页
  if (crew && !crew.admin) return <StaffApp />;
  return staff ? <StaffApp /> : <App />;
}

createRoot(document.getElementById('root')!).render(<Root />);
