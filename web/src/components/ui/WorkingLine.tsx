import './working-line.css';

/**
 * The one sign that something is under way whose length nobody knows: a thin line with a short run of
 * the accent crossing it. It is the only thing that moves on a waiting screen. `still` is work that
 * is set aside, where the line rests empty.
 */
export function WorkingLine({still=false}:{still?:boolean}){
  return <span className="working-line" data-still={still||undefined} aria-hidden="true"/>;
}
