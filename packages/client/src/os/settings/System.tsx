import { useSession } from '../session';

export function System() {
  const session = useSession();
  return (
    <>
      <h2>SYSTEM</h2>

      <h3>Power</h3>
      <button className="cos-btn" onClick={() => session.reboot()}>Reboot</button>
      <p className="cos-note">Your desktop and open windows are saved.</p>
    </>
  );
}
