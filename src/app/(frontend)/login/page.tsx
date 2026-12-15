import { Auth } from "../Auth";
export const metadata = { title: "Маяк Междумирья · Вход" };
export default function Page() {
  return <Auth mode="login" />;
}
