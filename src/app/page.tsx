import { Storefront } from "@/components/Storefront";

export default function Home() {
  // Read at request time so the same standalone build can serve each environment.
  const { NEXT_PUBLIC_PORTAL_LOGIN_URL } = process.env;
  return <Storefront portalLoginUrl={NEXT_PUBLIC_PORTAL_LOGIN_URL?.trim()} />;
}
