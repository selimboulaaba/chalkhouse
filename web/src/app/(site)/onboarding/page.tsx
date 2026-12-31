import type { Metadata } from "next";
import { Onboarding } from "./OnboardingForm";

export const metadata: Metadata = {
  title: "Pick your name",
};

export default function OnboardingPage() {
  return <Onboarding />;
}
