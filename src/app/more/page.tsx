import { FeatureLinks } from "@/components/ui/Features";

export const metadata = { title: "More" };

export default function More() {
  return (
    <>
      <h1>More</h1>
      <FeatureLinks items={["analysis", "tournaments", "lessons", "settings"]} />
    </>
  );
}
