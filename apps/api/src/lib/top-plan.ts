// The top plan (Enterprise), in one place. A feature released "to the top tier" is on for an account whose plan is Enterprise and whose subscription has not been cancelled.
export const TOP_PLAN = 'enterprise'
export const isTopPlan = (planName: string | null | undefined, subscriptionStatus?: string | null): boolean =>
  String(planName ?? '').trim().toLowerCase() === TOP_PLAN && subscriptionStatus !== 'cancelled'
