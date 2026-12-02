import { SaasConnectorPage } from "~/components/workspace/SaasConnectorPage";

export const metadata = { title: "GitHub Copilot connector" };

export default function GitHubConnectorPage() {
  return <SaasConnectorPage provider="github" />;
}
