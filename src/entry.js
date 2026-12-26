window.__ModuleLoader__.load({
  id: '@local/modu-writer',
  factory(require) {
    const React = require('react');
    // MODULES
    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        const id = '@local/modu-writer';
        const kind = 'modu-writer';
        function Launcher() {
          return React.createElement('button', {
            type: 'button', title: '在右侧栏打开墨渡',
            style: {background:'transparent',color:'inherit',border:'1px solid currentColor',borderRadius:6,fontSize:12,padding:'2px 9px',cursor:'pointer'},
            onClick: () => ctx.sidebarRight.openTab(kind)
          }, '墨渡 · 写作');
        }
        function Writer(props) {
          const host = React.useRef(null);
          const {tab} = props.useTabInfo();
          const busy = props.useInput(state => !!state.draft || !!state.claim);
          const occupied = React.useRef(busy);
          React.useLayoutEffect(() => { occupied.current = busy; }, [busy]);
          React.useEffect(() => {
            if (!tab.visible) return;
            const root = host.current.shadowRoot || host.current.attachShadow({mode:'open'});
            const cleanup = mountEditor(root, makeAsk(props.inputActions, occupied));
            return () => { cleanup(); root.replaceChildren(); };
          }, [props.sessionId, tab.visible, props.inputActions]);
          return React.createElement('div', {ref:host, style:{height:'100%',width:'100%',minWidth:0,overflow:'auto'}});
        }
        ctx.effect(() => ctx.sidebarRightTabs.register({id,kind,title:()=> '墨渡'}));
        const name = 'sidebar.right.pane.tab';
        ctx.slots.inject(name, () => ctx.slots.register({name,key:id}, Writer));
        const dock = 'conversation.composer.dock';
        ctx.slots.inject(dock, () => ctx.slots.register({name:dock,id:kind,order:5}, Launcher));
      }
    };
  }
});
