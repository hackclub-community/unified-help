"use client";

import { createContext, useContext } from "react";

export type TicketListItem = { id: string; programId: string };

// The ticket sidebar's currently loaded list, shared with the open ticket so
// it can step to the previous/next ticket.
export type TicketListState = {
  items: TicketListItem[];
  // matching tickets for the sidebar's current filters, across all pages
  total: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
};

const emptyList: TicketListState = {
  items: [],
  total: 0,
  hasMore: false,
  isLoadingMore: false,
  loadMore: () => {},
};

export const TicketListContext = createContext<TicketListState>(emptyList);

export function useTicketList() {
  return useContext(TicketListContext);
}
