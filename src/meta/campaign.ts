import type { CampaignMap, CampaignNode, CampaignState } from './types.js';

/**
 * Campaign content: maps contain nodes laid out on a grid. Nodes unlock
 * when their `requires` are cleared; clearing every required node of a map
 * satisfies its clear condition and unlocks the next map's start nodes.
 *
 * This is content skeleton — enemy decks are generated from `classId`
 * (or `bossId` for boss nodes) when a battle is launched.
 */

export const CAMPAIGN_MAPS: CampaignMap[] = [
  {
    id: 'ashen-roads',
    name: 'Ashen Roads',
    description: 'Bandit ambushes and ash wastes — learn the ropes.',
    nodes: [
      {
        id: 'm1-n1', mapId: 'ashen-roads', label: 'Roadside Ambush',
        x: 0.1, y: 0.5, isStart: true,
        enemy: { displayName: 'Roadside Ambusher', classId: 'warrior' },
        requires: [], rewardXp: 40, rewardGold: 25,
      },
      {
        id: 'm1-n2', mapId: 'ashen-roads', label: 'Ashen Shrine',
        x: 0.3, y: 0.3,
        enemy: { displayName: 'Cinder Acolyte', classId: 'sentinel' },
        requires: ['m1-n1'], rewardXp: 50, rewardGold: 30,
      },
      {
        id: 'm1-n3', mapId: 'ashen-roads', label: 'Thornwall',
        x: 0.3, y: 0.7,
        enemy: { displayName: 'Briar Stalker', classId: 'ranger' },
        requires: ['m1-n1'], rewardXp: 50, rewardGold: 30,
      },
      {
        id: 'm1-n4', mapId: 'ashen-roads', label: 'Ember Crossing',
        x: 0.55, y: 0.5,
        enemy: { displayName: 'Cinder Imp', classId: 'pyrelord' },
        requires: ['m1-n2', 'm1-n3'], rewardXp: 70, rewardGold: 45,
      },
      {
        id: 'm1-n5', mapId: 'ashen-roads', label: 'Gnoll Outpost',
        x: 0.8, y: 0.35,
        enemy: { displayName: 'Gnoll Warlord', bossId: 'gnoll-warlord' },
        requires: ['m1-n4'], rewardXp: 120, rewardGold: 80,
      },
      {
        id: 'm1-n6', mapId: 'ashen-roads', label: 'Ashen Gate',
        x: 0.8, y: 0.65,
        enemy: { displayName: 'Ashen Sentinel', classId: 'sentinel' },
        requires: ['m1-n4'], rewardXp: 90, rewardGold: 60,
      },
    ],
  },
  {
    id: 'emberwild',
    name: 'Emberwild Reach',
    description: 'A wildwood burning from within — paths split often.',
    unlocksAfterMap: 'ashen-roads',
    nodes: [
      {
        id: 'm2-n1', mapId: 'emberwild', label: 'Smoldering Gate',
        x: 0.1, y: 0.5, isStart: true,
        enemy: { displayName: 'Gate Warden', classId: 'warrior' },
        requires: [], rewardXp: 80, rewardGold: 50,
      },
      {
        id: 'm2-n2', mapId: 'emberwild', label: 'Howling Grove',
        x: 0.32, y: 0.25,
        enemy: { displayName: 'Wildspeaker', classId: 'trickster' },
        requires: ['m2-n1'], rewardXp: 90, rewardGold: 55,
      },
      {
        id: 'm2-n3', mapId: 'emberwild', label: 'Cinderfen',
        x: 0.32, y: 0.75,
        enemy: { displayName: 'Fen Stalker', classId: 'ranger' },
        requires: ['m2-n1'], rewardXp: 90, rewardGold: 55,
      },
      {
        id: 'm2-n4', mapId: 'emberwild', label: 'Pyre Hollow',
        x: 0.55, y: 0.5,
        enemy: { displayName: 'Pyre Dancer', classId: 'pyrelord' },
        requires: ['m2-n2', 'm2-n3'], rewardXp: 120, rewardGold: 75,
      },
      {
        id: 'm2-n5', mapId: 'emberwild', label: 'Thorned Arch',
        x: 0.75, y: 0.3,
        enemy: { displayName: 'Briar Matriarch', classId: 'trickster' },
        requires: ['m2-n4'], rewardXp: 110, rewardGold: 70,
      },
      {
        id: 'm2-n6', mapId: 'emberwild', label: 'Drowned Camp',
        x: 0.75, y: 0.7,
        enemy: { displayName: 'Camp Deserter', classId: 'assassin' },
        requires: ['m2-n4'], rewardXp: 110, rewardGold: 70,
      },
      {
        id: 'm2-n7', mapId: 'emberwild', label: 'Elder Dragon Perch',
        x: 0.92, y: 0.5,
        enemy: { displayName: 'Elder Dragon', bossId: 'elder-dragon' },
        requires: ['m2-n5', 'm2-n6'], rewardXp: 200, rewardGold: 140,
      },
    ],
  },
  {
    id: 'throne-of-cinders',
    name: 'Throne of Cinders',
    description: 'The final ascent — every path is guarded.',
    unlocksAfterMap: 'emberwild',
    nodes: [
      {
        id: 'm3-n1', mapId: 'throne-of-cinders', label: 'Cinder Stair',
        x: 0.1, y: 0.5, isStart: true,
        enemy: { displayName: 'Ashen Blade', classId: 'assassin' },
        requires: [], rewardXp: 120, rewardGold: 80,
      },
      {
        id: 'm3-n2', mapId: 'throne-of-cinders', label: 'Wyrm Roost',
        x: 0.3, y: 0.25,
        enemy: { displayName: 'Wyrm Warden', classId: 'pyrelord' },
        requires: ['m3-n1'], rewardXp: 130, rewardGold: 85,
      },
      {
        id: 'm3-n3', mapId: 'throne-of-cinders', label: 'Silent Gallery',
        x: 0.3, y: 0.75,
        enemy: { displayName: 'Hushed Duelist', classId: 'assassin' },
        requires: ['m3-n1'], rewardXp: 130, rewardGold: 85,
      },
      {
        id: 'm3-n4', mapId: 'throne-of-cinders', label: 'Cinder Throne Approach',
        x: 0.55, y: 0.5,
        enemy: { displayName: 'Throne Guard', classId: 'warrior' },
        requires: ['m3-n2', 'm3-n3'], rewardXp: 160, rewardGold: 110,
      },
      {
        id: 'm3-n5', mapId: 'throne-of-cinders', label: 'The Lich King',
        x: 0.9, y: 0.5,
        enemy: { displayName: 'The Lich King', bossId: 'lich-king' },
        requires: ['m3-n4'], rewardXp: 400, rewardGold: 300,
      },
    ],
  },
];

export function getMap(mapId: string): CampaignMap | undefined {
  return CAMPAIGN_MAPS.find((map) => map.id === mapId);
}

export function getNode(nodeId: string): CampaignNode | undefined {
  for (const map of CAMPAIGN_MAPS) {
    const node = map.nodes.find((entry) => entry.id === nodeId);
    if (node !== undefined) return node;
  }
  return undefined;
}

export function initialCampaignState(): CampaignState {
  return { unlockedNodes: [], clearedNodes: [], clearedMaps: [] };
}

/** Recompute playable node ids: requires must all be cleared, and the node's
 *  map must be reachable (predecessor map cleared). */
export function computeUnlockedNodes(state: CampaignState): string[] {
  const cleared = new Set(state.clearedNodes);
  const unlocked: string[] = [];
  for (const map of CAMPAIGN_MAPS) {
    if (
      map.unlocksAfterMap !== undefined &&
      !state.clearedMaps.includes(map.unlocksAfterMap)
    ) {
      continue;
    }
    for (const node of map.nodes) {
      if (node.requires.every((req) => cleared.has(req))) {
        unlocked.push(node.id);
      }
    }
  }
  return unlocked;
}

/** Node ids currently playable. */
export function unlockedNodeIds(state: CampaignState): Set<string> {
  return new Set(state.unlockedNodes.length > 0 ? state.unlockedNodes : computeUnlockedNodes(state));
}

/**
 * Mark a node cleared; recomputes unlocked nodes and detects map clears.
 */
export function clearNode(
  state: CampaignState,
  nodeId: string,
): CampaignState {
  if (state.clearedNodes.includes(nodeId)) return state;
  const clearedNodes = [...state.clearedNodes, nodeId];
  const clearedMaps = [...state.clearedMaps];
  // A map is cleared when every non-start node is cleared.
  for (const map of CAMPAIGN_MAPS) {
    if (clearedMaps.includes(map.id)) continue;
    const required = map.nodes.filter((node) => node.isStart !== true);
    if (required.length > 0 && required.every((node) => clearedNodes.includes(node.id))) {
      clearedMaps.push(map.id);
    }
  }
  const next: CampaignState = { unlockedNodes: [], clearedNodes, clearedMaps };
  next.unlockedNodes = computeUnlockedNodes(next);
  return next;
}

/** Maps currently reachable (start map + maps whose predecessor cleared). */
export function availableMaps(state: CampaignState): CampaignMap[] {
  return CAMPAIGN_MAPS.filter(
    (map) =>
      map.unlocksAfterMap === undefined ||
      state.clearedMaps.includes(map.unlocksAfterMap),
  );
}
