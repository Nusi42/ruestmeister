// THE PLACES PAGE: the "Pick a place" picker as a
// page of its own, to look a place up — its stages, rounds, champions and
// their stats — without a caller waiting for a pick. The picker draws
// itself as the page when it is given no `use`.
import { useAccount } from "../optimizer/useAccount";
import { StagePickerDialog } from "../stagePicker";

export default function PlacesPage() {
  const { heroOf } = useAccount();
  return <StagePickerDialog initial={null} aim="stage" heroOf={heroOf} />;
}
