import { Alert } from 'react-native';
import type { Space } from './model';
import { Card, Choice } from './parts';

type SpacesProps = { spaces: Space[]; onPick: (space: Space) => void; onLeave: (id: string) => void };

export function Spaces({ spaces, onPick, onLeave }: SpacesProps) {
  return (
    <Card>
      {spaces.map(space => (
        <Choice
          key={space.id}
          label={space.name}
          value={space.mode || 'Can’t be read'}
          picked={space.active}
          onPress={() => (space.mode ? space.active || onPick(space) : askToLeave(space, onLeave))}
        />
      ))}
    </Card>
  );
}

const FORGETS = 'This phone forgets its keys. Coming back takes a new join link.';

export function askToLeave({ id, name }: { id: string; name: string }, onLeave: (id: string) => void, does = FORGETS) {
  Alert.alert(`Leave ${name}?`, does, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Leave', style: 'destructive', onPress: () => onLeave(id) },
  ]);
}
