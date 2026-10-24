// Re-export so existing imports keep working. The implementation (context
// provider + hook) lives in SubscriptionProvider.tsx because it contains JSX.
export { SubscriptionProvider, useSubscription, type UseSubscription } from "./SubscriptionProvider";
