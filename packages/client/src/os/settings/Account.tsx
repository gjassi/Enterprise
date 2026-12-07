import { useSession } from '../session';

export function Account() {
  const session = useSession();
  return (
    <>
      <h2>ACCOUNT</h2>

      <h3>Operator</h3>
      <p>{session.email}</p>
      <button className="cos-btn" onClick={() => session.logout()}>Log out</button>
    </>
  );
}
