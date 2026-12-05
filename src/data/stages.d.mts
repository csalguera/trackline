export const stageDefinitions: readonly [
  { readonly id: 'interested'; readonly label: 'Interested'; readonly submitted: false },
  { readonly id: 'applied'; readonly label: 'Applied'; readonly submitted: true },
  { readonly id: 'phone-screen'; readonly label: 'Phone Screen'; readonly submitted: true },
  { readonly id: 'assessment'; readonly label: 'Assessment'; readonly submitted: true },
  { readonly id: 'interview'; readonly label: 'Interview'; readonly submitted: true },
  { readonly id: 'final-interview'; readonly label: 'Final Interview'; readonly submitted: true },
  { readonly id: 'offer'; readonly label: 'Offer'; readonly submitted: true },
]
export function isSubmittedStage(stageId: string): boolean
