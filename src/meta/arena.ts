import type { ArenaLobby, ArenaMode, ArenaPlayer, LobbyStatus } from './types.js';

/**
 * Arena skeleton: lobby data model + local state transitions. There is no
 * networking layer yet — lobbies persist in MetaState.lobbies so the UI can
 * be built against the real shape; actual matchmaking is a follow-up.
 */

const ARENA_RATING_START = 1000;

export function createLobby(
  name: string,
  mode: ArenaMode,
  hostName: string,
  hostClassId?: string,
): ArenaLobby {
  const host: ArenaPlayer = {
    name: hostName,
    rating: ARENA_RATING_START,
    ...(hostClassId === undefined ? {} : { classId: hostClassId }),
    ready: false,
  };
  return {
    id: `lobby-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`,
    mode,
    name,
    status: 'waiting',
    hostName,
    players: [host],
    maxPlayers: 2,
    createdAt: Date.now(),
  };
}

export function joinLobby(lobby: ArenaLobby, player: ArenaPlayer): ArenaLobby | null {
  if (lobby.status !== 'waiting') return null;
  if (lobby.players.length >= lobby.maxPlayers) return null;
  if (lobby.players.some((entry) => entry.name === player.name)) return null;
  return { ...lobby, players: [...lobby.players, player] };
}

export function leaveLobby(lobby: ArenaLobby, playerName: string): ArenaLobby {
  const players = lobby.players.filter((entry) => entry.name !== playerName);
  // Host leaving cancels the lobby unless someone else remains — skeleton
  // keeps it simple: empty lobby is cancelled.
  const status: LobbyStatus =
    players.length === 0 ? 'cancelled' : lobby.status;
  return { ...lobby, players, status };
}

export function setPlayerReady(lobby: ArenaLobby, playerName: string, ready: boolean): ArenaLobby {
  return {
    ...lobby,
    players: lobby.players.map((entry) =>
      entry.name === playerName ? { ...entry, ready } : entry,
    ),
  };
}

/** All players ready + enough players -> match can start. */
export function canStartMatch(lobby: ArenaLobby): boolean {
  return (
    lobby.status === 'waiting' &&
    lobby.players.length >= 2 &&
    lobby.players.every((entry) => entry.ready)
  );
}

export function startMatch(lobby: ArenaLobby): ArenaLobby {
  if (!canStartMatch(lobby)) return lobby;
  return { ...lobby, status: 'active' };
}

export function finishMatch(lobby: ArenaLobby): ArenaLobby {
  return lobby.status === 'active' ? { ...lobby, status: 'finished' } : lobby;
}

/** Ranked lobbies sort by host rating desc (skeleton ordering). */
export function sortLobbies(lobbies: ArenaLobby[]): ArenaLobby[] {
  return [...lobbies].sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === 'ranked' ? -1 : 1;
    const ratingA = a.players[0]?.rating ?? 0;
    const ratingB = b.players[0]?.rating ?? 0;
    return ratingB - ratingA;
  });
}
