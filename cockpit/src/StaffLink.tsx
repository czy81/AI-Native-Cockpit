// 设置页「部门上报链接」：复制链接、生成二维码（本机生成，不经过外面的服务）、手机上一键分享链接和二维码图片
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import qrcode from 'qrcode-generator';
import { toast, useStore } from './store';
import { copyStaffLink, staffUrl } from './Panels';

/** 把网址画成一张带白边和说明文字的 PNG 二维码 */
function qrPng(url: string, caption: string): Promise<Blob> {
  const q = qrcode(0, 'M');
  q.addData(url);
  q.make();
  const n = q.getModuleCount();
  const cell = 10, pad = cell * 4, foot = 64;
  const size = n * cell + pad * 2;
  const cv = document.createElement('canvas');
  cv.width = size; cv.height = size + foot;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(pad + c * cell, pad + r * cell, cell, cell);
  g.fillStyle = '#222'; g.textAlign = 'center';
  g.font = '600 22px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif';
  g.fillText(caption, size / 2, size + 22);
  return new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('二维码生成失败'))), 'image/png'));
}

const canShareFiles = (f: File) => typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] });

export function StaffLink() {
  const company = useStore((x) => x.company.name);
  const publicUrl = useStore((x) => x.publicUrl);
  const url = staffUrl();
  const [img, setImg] = useState<{ blob: Blob; src: string } | null>(null);
  const [open, setOpen] = useState(false);
  const caption = `${company} · 部门上报`;
  const fileName = `${company}-部门上报二维码.png`;

  // 链接变了（换了公网地址）就重画
  useEffect(() => {
    if (!url) return;
    let src = '';
    qrPng(url, caption).then((blob) => { src = URL.createObjectURL(blob); setImg({ blob, src }); }).catch((e) => toast(e.message));
    return () => { if (src) URL.revokeObjectURL(src); };
  }, [url, caption]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [open]);

  async function share() {
    if (!url) return;
    const file = img ? new File([img.blob], fileName, { type: 'image/png' }) : null;
    try {
      if (file && canShareFiles(file)) await navigator.share({ title: caption, text: `${caption}：${url}`, files: [file] });
      else if (navigator.share) await navigator.share({ title: caption, text: caption, url });
      else copyStaffLink();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') copyStaffLink();
    }
  }
  function save() {
    if (!img) return;
    const a = document.createElement('a');
    a.href = img.src; a.download = fileName; a.click();
    toast('二维码图片已保存');
  }

  return (
    <div className="panel" style={{ marginTop: 14 }}>
      <div className="panel-h">部门上报链接
        {url && <span className="right-btn link-btns">
          <button className="btn sm" onClick={copyStaffLink}>复制链接</button>
          <button className="btn sm" disabled={!img} onClick={() => setOpen(true)}>二维码</button>
          {typeof navigator.share === 'function' && <button className="btn sm pri-o" onClick={share}>分享</button>}
        </span>}
      </div>
      {url
        ? <div className="mono link-url">{url}</div>
        : <div className="muted">在线版不发上报链接，部门上报走本机后台。</div>}
      {url && !publicUrl && <div className="note">现在只有同一个 WiFi 能打开，要发给外面的人先跑 <code>npm run share</code>。</div>}

      {open && img && createPortal(
        <div className="qr-mask" onClick={() => setOpen(false)}>
          <div className="qr-box" role="dialog" aria-label="部门上报二维码" onClick={(e) => e.stopPropagation()}>
            <img src={img.src} alt="部门上报二维码" />
            <div className="mono qr-url">{url}</div>
            <div className="qr-acts">
              <button className="btn" onClick={() => setOpen(false)}>关闭</button>
              <button className="btn" onClick={copyStaffLink}>复制链接</button>
              <button className="btn" onClick={save}>保存图片</button>
              {typeof navigator.share === 'function' && <button className="btn pri-o" onClick={share}>分享</button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
