import { SaasConnectorPage } from "~/components/workspace/SaasConnectorPage";

export const metadata = { title: "Slack connector" };
// The connect action runs the first sync in after(); match the sync budget.
export const maxDuration = 300;

export default function SlackConnectorPage() {
  return <SaasConnectorPage provider="slack" />;
}
