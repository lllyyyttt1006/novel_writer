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
          const [collapsed, setCollapsed] = React.useState(false);
          React.useEffect(() => () => active.current?.dispose(), [props.sessionId]);
          function open(e) {
            if (active.current) return active.current.resume();
            const launcher = e.currentTarget;
            const doc = e.currentTarget.ownerDocument;
            const dialog = doc.createElement('dialog');
            dialog.setAttribute('aria-label','墨渡 · 小说工作台');
            dialog.style.cssText = 'position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:#fffefa;color:#21493f;overflow:hidden;flex-direction:column';
            const bar = doc.createElement('div');
            bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:0 15px;height:32px;flex:none;background:#183e36;color:#f4f4e9;font:12px sans-serif';
            bar.style.cssText += ';-webkit-app-region:no-drag;min-height:44px;gap:10px;padding-top:env(safe-area-inset-top);';
            const hint = doc.createElement('span');
            hint.textContent = '收起后可新建会话 · 切换前请另存候选稿';
            hint.style.cssText='overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
            const back = doc.createElement('button');
            back.textContent = '← 返回 DSH';
            back.style.cssText = 'flex:none;color:#183e36;background:#fffefa;border:0;border-radius:6px;cursor:pointer;font:600 14px sans-serif;padding:7px 12px;-webkit-app-region:no-drag';
            const close = doc.createElement('button');
            close.textContent = '关闭墨渡 ×';
            close.style.cssText = 'flex:none;color:inherit;background:none;border:0;cursor:pointer;font:inherit;padding:6px;-webkit-app-region:no-drag';
            bar.append(back,hint,close);
            const host = doc.createElement('div');
            host.style.cssText='flex:1;min-height:0;isolation:isolate';
            dialog.append(bar,host);
            doc.body.append(dialog);
            let cleanup;
            function dispose() {
              try { cleanup?.(); } finally { dialog.close(); dialog.remove(); active.current=null; }
            }
            function collapse() {
              try { cleanup?.suspend?.(); } finally {
                dialog.close();
                dialog.style.display='none';
                setCollapsed(true);
                launcher.focus({preventScroll:true});
              }
            }
            function resume() {
              if (dialog.open) return;
              dialog.style.display='flex';
              dialog.showModal();
              setCollapsed(false);
            }
            close.onclick = () => { if (cleanup?.canClose?.() !== false) dispose(); };
            back.onclick = collapse;
            dialog.oncancel = ev => { ev.preventDefault(); collapse(); };
            active.current={dispose,resume};
            try {
              resume();
              const root=host.attachShadow({mode:'open'});
              cleanup=mountEditor(root,makeAsk(ctx,props));
              // Keep a return action below desktop window controls as well.
              const minimize = doc.createElement('button');
              minimize.textContent = '收起到 DSH';
              minimize.title = '返回会话列表，可新建会话（Esc）';
              minimize.style.webkitAppRegion = 'no-drag';
              minimize.onclick = collapse;
              root.querySelector('.tools').prepend(minimize);
            } catch (error) {
              dispose();
              doc.defaultView.alert('墨渡无法打开：'+error.message);
            }
          }
          return React.createElement('button',{type:'button',onClick:open,title:'打开小说工作台',style:{background:'transparent',color:'inherit',border:'1px solid currentColor',borderRadius:6,fontSize:12,padding:'2px 9px',cursor:'pointer'}},collapsed && active.current ? '墨渡 · 继续写作' : '墨渡 · 写作');
        }
        const name='conversation.composer.dock';
        ctx.slots.inject(name,()=>ctx.slots.register({name,id:'modu-writer',order:5},Launcher));
      }
    };
  }
});
