import { Metadata } from "next";
import PricingClient from "./PricingClient";

export const metadata: Metadata = {
  title: "Plans & Pricing · Panoptes",
  description:
    "Choose the right Panoptes plan for your team. Start free, scale to Pro or Enterprise as your cloud grows.",
};

export default function PlansPage() {
  return <PricingClient />;
}
