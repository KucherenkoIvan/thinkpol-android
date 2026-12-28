import { useEffect, useState, useSyncExternalStore } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { Join, Joining } from './Join';
import { Page } from './parts';
import { Head, Space } from './Space';
import { Store } from './store';

export function App() {
  const [store] = useState(() => new Store());
  useEffect(() => store.run(), [store]);
  const look = useSyncExternalStore(store.subscribe, () => store.look);
  const dark = useColorScheme() === 'dark';
  return (
    <>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <Shown store={store} look={look} />
    </>
  );
}

function Shown({ store, look }: { store: Store; look: Store['look'] }) {
  const { page, failure } = look;
  const refusal = failure ? [failure] : [];
  switch (page.kind) {
    case 'nothing':
      return <Page head={<Head look={look} />} lines={refusal} />;
    case 'join':
      return (
        <Join
          hasLink={page.hasLink}
          lines={look.says ? [look.says, ...refusal] : refusal}
          onJoin={form => store.join(form)}
          onCancel={() => store.turned()}
        />
      );
    case 'joining':
      return (
        <Joining
          eye={look.eye}
          title={look.title}
          joinCode={page.joinCode}
          until={page.until}
          lines={refusal}
          onStop={() => store.giveUpJoining()}
        />
      );
    case 'space':
      return (
        <Space
          look={look}
          controls={page.controls}
          act={action => store.act(action)}
          onTurn={() => store.turned()}
          onLeave={() => store.leave()}
        />
      );
  }
}
