// A rotating family of ellipses, drawn once as a static SVG.
export function Orbit(){
  return <svg className="locus-orbit" viewBox="-116 -116 232 232" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth=".85">
      {Array.from({length:64},(_,i)=>
        <ellipse key={i} cx="39" rx="67" ry="38" transform={`rotate(${i*5.625}) rotate(38 39 0)`}/>)}
    </g>
  </svg>;
}
