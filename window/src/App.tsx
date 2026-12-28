import { useEffect, useState, useSyncExternalStore } from 'react';
import { StatusBar, useColorScheme } from 'react-native';
import { Join, Joining } from './Join';
import { Page } from './parts';
import { Service } from './service';
import { Head, Space } from './Space';

export function App() {
  const [service] = useState(() => new Service());
  useEffect(() => service.run(), [service]);
  const look = useSyncExternalStore(service.subscribe, () => service.look);
  const dark = useColorScheme() === 'dark';
  return (
    <>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <Shown service={service} look={look} />
    </>
  );
}

function Shown({ service, look }: { service: Service; look: Service['look'] }) {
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
          onJoin={form => service.join(form)}
          onCancel={() => service.turned()}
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
          onStop={() => service.giveUpJoining()}
        />
      );
    case 'space':
      return (
        <Space
          look={look}
          controls={page.controls}
          act={action => service.act(action)}
          onTurn={() => service.turned()}
        />
      );
  }
}
