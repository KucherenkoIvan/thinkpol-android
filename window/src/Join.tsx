import type { ReactNode } from 'react';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type * as api from './gen/localapi_pb';
import type { Eye } from './model';
import { Button, Card, Field, Page, Row, Says, SwitchRow, Tile } from './parts';
import { dateText, machineName } from './words';

type JoinProps = {
  hasLink: boolean;
  lines: string[];
  onJoin: (form: api.JoinRequestJson) => void;
  /** Lets go of the opened link. */
  onCancel: () => void;
  children?: ReactNode;
};

export function Join({ hasLink, lines, onJoin, onCancel, children }: JoinProps) {
  const [link, setLink] = useState('');
  const [name, setName] = useState(() => machineName((Platform.constants as { Model?: string }).Model ?? ''));
  const [lan, setLan] = useState(true);
  const [tunnel, setTunnel] = useState(true);
  const join = () => onJoin({ link: link.trim(), name: name.trim(), lan, tunnel });
  const foot = (
    <>
      {hasLink ? <Button plain label="Cancel" onPress={onCancel} /> : <View />}
      <Button label="Join" onPress={join} />
    </>
  );
  return (
    <Page title="Join a space" onBack={hasLink ? onCancel : undefined} lines={lines} foot={foot}>
      {!hasLink && <Field label="Join link" value={link} placeholder="thinkpol://join/…" onChange={setLink} />}
      <Field label="Name" value={name} onChange={setName} />
      <Card>
        <SwitchRow label="Reach other machines" on={lan} onChange={setLan} />
        <SwitchRow label="Internet through the space" on={tunnel} onChange={setTunnel} />
      </Card>
      {children}
    </Page>
  );
}

type JoiningProps = {
  eye: Eye;
  title: string;
  joinCode: string;
  until?: string;
  lines: string[];
  onStop: () => void;
  children?: ReactNode;
};

export function Joining({ eye, title, joinCode, until, lines, onStop, children }: JoiningProps) {
  return (
    <Page title={title} lines={lines} foot={<Button plain label="Stop joining" onPress={onStop} />}>
      <View style={styles.tile}>
        <Tile eye={eye} size={84} />
      </View>
      <View style={styles.code}>
        <Says size={50} bold center>
          {joinCode || '– – –'}
        </Says>
      </View>
      <Card>
        <Row label="Compare with" value="whoever sent the link" />
        {until && <Row label="Until" value={dateText(new Date(until))} />}
      </Card>
      {children}
    </Page>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', paddingTop: 20 },
  code: { paddingVertical: 12 },
});
