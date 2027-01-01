import { useState } from 'react';

import BattleScreen from './components/BattleScreen';
import BossBattleScreen from './components/BossBattleScreen';
import BossLobbyScreen from './components/BossLobbyScreen';
import DeckBuilderScreen from './components/DeckBuilderScreen';
import MetaScreen from './components/MetaScreen';
import { useBossBattle } from './hooks/useBossBattle';
import { useBattle } from './hooks/useBattle';
import type { BossDefinition, BossDifficulty } from './engine/bossData.js';
import type { Card } from './engine/types.js';

type Screen =
  | { name: 'builder' }
  | { name: 'meta' }
  | { name: 'battle'; deck: Card[]; classId?: string }
  | { name: 'boss-lobby' }
  | {
      name: 'boss-battle';
      decks: Card[][];
      heroClassIds?: (string | undefined)[];
      boss: BossDefinition;
      difficulty: BossDifficulty;
    };

function BattleView({
  deck,
  classId,
  onExit,
}: {
  deck: Card[] | null;
  classId?: string;
  onExit: () => void;
}) {
  const battle = useBattle(deck, classId);
  return <BattleScreen battle={battle} onExit={onExit} />;
}

function BossBattleView({
  decks,
  heroClassIds,
  boss,
  difficulty,
  onExit,
}: {
  decks: Card[][];
  heroClassIds?: (string | undefined)[];
  boss: BossDefinition;
  difficulty: BossDifficulty;
  onExit: () => void;
}) {
  const battle = useBossBattle(decks, boss, difficulty, heroClassIds);
  return (
    <BossBattleScreen
      battle={battle}
      difficulty={difficulty}
      onExit={onExit}
    />
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'builder' });

  switch (screen.name) {
    case 'meta':
      return <MetaScreen onExit={() => setScreen({ name: 'builder' })} />;
    case 'battle':
      return (
        <BattleView
          deck={screen.deck}
          classId={screen.classId}
          onExit={() => setScreen({ name: 'builder' })}
        />
      );
    case 'boss-lobby':
      return (
        <BossLobbyScreen
          onStart={(decks, heroClassIds, boss, difficulty) =>
            setScreen({ name: 'boss-battle', decks, heroClassIds, boss, difficulty })
          }
          onExit={() => setScreen({ name: 'builder' })}
        />
      );
    case 'boss-battle':
      return (
        <BossBattleView
          decks={screen.decks}
          heroClassIds={screen.heroClassIds}
          boss={screen.boss}
          difficulty={screen.difficulty}
          onExit={() => setScreen({ name: 'boss-lobby' })}
        />
      );
    default:
      return (
        <DeckBuilderScreen
          onBattle={(deck, classId) =>
            setScreen({ name: 'battle', deck, classId })
          }
          onBossMode={() => setScreen({ name: 'boss-lobby' })}
          onMeta={() => setScreen({ name: 'meta' })}
        />
      );
  }
}
