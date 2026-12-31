import Link from "next/link";
import { FeatureLinks } from "@/components/ui/Features";
import { Icon, Knight } from "@/components/ui/Icon";

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="art" aria-hidden="true"><Knight /></div>
        <div className="relative">
          <div className="rating"><Icon name="rating" size={18} />Player rating <strong>Unrated</strong></div>
          <h1>Your next move.</h1>
          <p>A little better every day.</p>
          <Link className="action" href="/train"><Icon name="train" />Training<Icon name="arrow" size={19} /></Link>
          <small className="development">In development</small>
        </div>
      </section>
      <h2 className="explore">Explore</h2>
      <FeatureLinks items={["play", "analysis", "tournaments", "lessons"]} />
    </>
  );
}
