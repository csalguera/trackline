export const stageDefinitions = [
  { id: 'interested', label: 'Interested', submitted: false },
  { id: 'applied', label: 'Applied', submitted: true },
  { id: 'phone-screen', label: 'Phone Screen', submitted: true },
  { id: 'assessment', label: 'Assessment', submitted: true },
  { id: 'interview', label: 'Interview', submitted: true },
  { id: 'final-interview', label: 'Final Interview', submitted: true },
  { id: 'offer', label: 'Offer', submitted: true },
]

export function isSubmittedStage(stageId) {
  return stageDefinitions.find((stage) => stage.id === stageId)?.submitted === true
}
