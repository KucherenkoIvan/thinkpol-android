import { useEffect, useState, useSyncExternalStore } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { Join, Joining } from './Join';
import { Page, Title } from './parts';
import { Head, Space } from './Space';
import { askToLeave, Spaces } from './Spaces';
import { Store } from './store';

const JOINS_AGAIN = 'This phone joins again as a new device.';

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
  const spaces = (
    <Spaces spaces={look.spaces} onPick={space => store.switchTo(space)} onLeave={id => store.leave(id)} />
  );
  const instead = look.spaces.length > 0 && (
    <>
      <Title>Spaces</Title>
      {spaces}
    </>
  );
  switch (page.kind) {
    case 'nothing':
      return <Page head={<Head look={look} />} lines={refusal} />;
    case 'join':
      return (
        <Join
          hasLink={page.hasLink}
          lines={look.says ? [look.says, ...refusal] : refusal}
          onJoin={form => store.join(form, (space, onLeave) => askToLeave(space, onLeave, JOINS_AGAIN))}
          onCancel={() => store.turned()}
        >
          {instead}
        </Join>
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
        >
          {instead}
        </Joining>
      );
    case 'space':
      return (
        <Space
          // What is open or half done there is that space’s.
          key={page.controls.space.id}
          look={look}
          spaces={spaces}
          controls={page.controls}
          act={action => store.act(action)}
          onRefresh={() => store.refresh()}
          onTurn={() => store.turned()}
          onLeave={id => store.leave(id)}
          onAskForLocalNetwork={() => store.askForLocalNetwork()}
          onShown={() => store.spaceShown()}
        />
      );
  }
}
