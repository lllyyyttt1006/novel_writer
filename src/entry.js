window.__ModuleLoader__.load({
  id: '@local/modu-writer',
  factory(require) {
    const React = require('react');
    // MODULES
    return {
      inject: ['slots','remote','remote.commands'],
      apply(ctx) {
        function Launcher(props) {
          const active = React.useRef(null);
          React.useEffect(() => () => active.current?.dispose(), [props.sessionId]);
          function open(e) {
            if (active.current) return;
            const doc = e.currentTarget.ownerDocument;
            const dialog = doc.createElement('dialog');
            dialog.setAttribute('aria-label','墨渡 · 小说工作台');
            dialog.style.cssText = 'position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:#fffefa;color:#21493f;overflow:hidden;flex-direction:column';
            const bar = doc.createElement('div');
            bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:0 15px;height:32px;flex:none;background:#183e36;color:#f4f4e9;font:12px sans-serif';
            bar.textContent = '墨渡　/　手稿保存在此浏览器，请定期备份';
            const back = doc.createElement('button');
            back.textContent = '返回会话　×';
            back.style.cssText = 'color:inherit;background:none;border:0;cursor:pointer;font:inherit;padding:6px';
            bar.append(back);
            const host = doc.createElement('div');
            host.style.cssText='flex:1;min-height:0;isolation:isolate';
            dialog.append(bar,host);
            doc.body.append(dialog);
            let cleanup;
            function dispose() {
              try { cleanup?.(); } finally { dialog.close(); dialog.remove(); active.current=null; }
            }
            back.onclick = () => { if (cleanup?.canClose?.() !== false) dispose(); };
            dialog.oncancel = ev => { ev.preventDefault(); back.click(); };
            active.current={dispose};
            try {
              dialog.showModal();
              dialog.style.display='flex';
              cleanup=mountEditor(host.attachShadow({mode:'open'}),makeAsk(ctx,props));
            } catch (error) {
              dispose();
              doc.defaultView.alert('墨渡无法打开：'+error.message);
            }
          }
          return React.createElement('button',{type:'button',onClick:open,title:'打开小说工作台',style:{background:'transparent',color:'inherit',border:'1px solid currentColor',borderRadius:6,fontSize:12,padding:'2px 9px',cursor:'pointer'}},'墨渡 · 写作');
        }
        const name='conversation.composer.dock';
        ctx.slots.inject(name,()=>ctx.slots.register({name,id:'modu-writer',order:5},Launcher));
      }
    };
  }
});
