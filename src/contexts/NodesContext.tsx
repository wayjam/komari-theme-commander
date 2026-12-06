import { createContext, useContext } from 'react';
import type { NodeWithStatus } from '@/services/api';

export interface NodesContextType {
  nodes: NodeWithStatus[];
  loading: boolean;
  refreshNodes: () => Promise<void>;
  hubNodeUuid: string | null;
}

export const NodesContext = createContext<NodesContextType>({
  nodes: [],
  loading: false,
  refreshNodes: async () => {},
  hubNodeUuid: null,
});
export function useNodesContext() {
  return useContext(NodesContext);
}
