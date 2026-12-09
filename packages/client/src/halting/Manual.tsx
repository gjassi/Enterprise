import { HALTING_COOLDOWN_S, TALLY_MAX_LENGTH } from '@enterprise/shared';

/** The TALLY-6 operator's manual: the machine, and how the Bureau pays. */
export function Manual() {
  return (
    <div className="hb-manual">
      <h2>TALLY-6 · OPERATOR’S MANUAL</h2>
      <p className="hb-dim">Issued by the Department of Decidable Affairs. Read in full before operating. Reading in part is also permitted.</p>

      <h3>The machine</h3>
      <p>Four registers, <b>A B C D</b>, each holding a whole number from 0 up. Inputs go into A, B, … before the first step; everything else starts at 0.</p>
      <table className="hb-ops">
        <tbody>
          <tr><td>INC r</td><td>add 1 to r</td></tr>
          <tr><td>DEC r</td><td>subtract 1 from r (0 stays 0)</td></tr>
          <tr><td>JZ r L</td><td>jump to label L if r is 0</td></tr>
          <tr><td>JMP L</td><td>jump to label L</td></tr>
          <tr><td>OUT r</td><td>file r on the output tape</td></tr>
          <tr><td>HLT</td><td>halt (running off the end halts too)</td></tr>
        </tbody>
      </table>
      <p>One instruction per line. Put <b>label:</b> before an instruction, or on a line of its own (a label after the last line means “the end”). Anything after <b>;</b> is a comment. Case doesn’t matter.</p>
      <p>A <b>step</b> is one executed instruction, HLT included. A program’s <b>length</b> is its number of instructions; labels and comments are free. Limit: {TALLY_MAX_LENGTH} instructions.</p>
      <pre className="hb-example">{`; file A + B
loop: JZ B done
      DEC B
      INC A
      JMP loop
done: OUT A`}</pre>

      <h3>Cases</h3>
      <p><b>Trace</b>: a program and an input far too large to run. Run it on small inputs, find the pattern, and file what it would produce.</p>
      <p><b>Halt</b>: how long a program runs, or whether it stops at all.</p>
      <p><b>Golf</b>: write the shortest program meeting a specification. Every bounty tier your length reaches pays once. The Bureau tests on its own inputs as well as the ones shown.</p>

      <h3>Payment</h3>
      <p>Bounties are paid in CosmoCoin into your CosmoBank account, once per case or tier. A rejected answer closes that case to you for {HALTING_COOLDOWN_S} seconds. Wrong golf programs cost nothing but pride.</p>
      <p className="hb-dim">The Bureau regrets that it cannot decide, in general, whether a program halts. It has decided not to let this stop it.</p>
    </div>
  );
}
