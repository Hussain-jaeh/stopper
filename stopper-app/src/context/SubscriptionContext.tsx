import { createContext, useContext } from 'react';

interface SubscriptionContextValue {
  isEntitled: boolean;
  showPaywall: () => void;
}

export const SubscriptionContext = createContext<SubscriptionContextValue>({
  isEntitled: true,
  showPaywall: () => {},
});

export function useSubscription() {
  return useContext(SubscriptionContext);
}
