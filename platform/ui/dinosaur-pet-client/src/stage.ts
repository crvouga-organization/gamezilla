import { anatomy } from './anatomy';
import type { DinosaurParts } from './catalog';
import { costume } from './costume';
import { face } from './face';
import type { Frame } from './performance';
import { Sculpture } from './sculpture';

const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 pigment;
layout(location=3) in float finish;
layout(location=4) in float joint;
uniform vec4 pose;
uniform vec4 lens;
uniform vec4 act;
uniform vec4 steps;
uniform vec4 head;
uniform float partner;
out vec3 n;
out vec3 color;
out vec3 object;
out float shine;
out float shade;
mat2 turn(float angle){
 float c=cos(angle),s=sin(angle);
 return mat2(c,s,-s,c);
}
void main(){
 if(joint==6.){
   object=vec3(position.xy,lens.w*(1.-act.w*2.));
   color=pigment; n=normal; shine=-1.-abs(partner);shade=1.;
   gl_Position=vec4(position.xy,.96,1.);
   return;
 }
 vec3 p=position;
 vec3 norm=normal;
 float time=head.x;
 float sleep=head.y;
 float nod=head.z;
 float breath=sin(time*2.35)*.023;
 float sway=sin(time*1.36)*.025+act.z;
 float lean=.047*sin(time*.92)+nod;
 float lift=max(steps.x,steps.z);
 float stepDepth=.5*(steps.y+steps.w);
 float weightTransfer=.53*(steps.x-steps.z);
 float rise=breath+.24*lift-.274*sleep+.7*nod*nod;
 float blink=smoothstep(.0,.099,abs(mod(time+.63,4.4)-2.2));
 float gaze=sin(time*.96)*.168+sin(time*1.98)*.048;
 if(partner!=0.){
   // Turn toward the other player. Every few breaths they exchange small nods.
   float reply=max(0.,sin((time-.36*partner)*.93));
   gaze=.39*gaze-partner*(.17+.14*reply);
   nod+=.09*pow(reply,8.);
 }
 if(joint==2.){
   p.y=lens.y+.073+pose.w+(p.y-lens.y-.073-pose.w)*(.067+.933*blink*(1.-sleep));
   p.x+=.083*gaze;
 }
 bool leg=joint==7. || joint==8.;
 if(joint==1.||joint==2.){
   p=(p-vec3(0.,lens.y-.4,0.))*pose.z+vec3(0.,lens.y-.4,0.);
   if(lens.y>2.)p=(p-vec3(0.,lens.y,0.))*.836+vec3(0.,lens.y,.066);
   mat2 tilt=turn(lean+breath+act.z);
   mat2 glance=turn(gaze+.58*nod);
   mat2 bow=turn(.031*sin(1.54*time)+sleep*.231-.24*act.w+.28*lift);
   p.y-=lens.y;
   p.yz=bow*p.yz;norm.yz=bow*norm.yz;
   p.xz=glance*p.xz;norm.xz=glance*norm.xz;
   p.xy=tilt*p.xy;norm.xy=tilt*norm.xy;
   p.y+=lens.y+rise;
 }else if(joint==3.){
   float wag=smoothstep(.0,1.55,-p.z);
   p.x+=wag*(.249*sin(time*1.9-wag*.83)-act.z*2.1+nod);
   p.y+=wag*(breath+.26*lift);
 }else if(joint==4.||joint==9.){
   float k=joint==4.?-1.:1.;
   // Rotate around the shoulder, keeping the arm attached during a stride.
   float wave=(partner>0.?-k:k)>0.?act.x:act.y;
   mat2 swing=turn(k*wave);
   mat2 reach=turn(-wave*.34-k*.85*(steps.y-steps.w));
   vec3 hinge=vec3(.482*k,.991,.128);
   p-=hinge;
   p.yz=reach*p.yz;norm.yz=reach*norm.yz;
   p.xy=swing*p.xy;norm.xy=swing*norm.xy;
   p+=hinge;
   p.y+=.54*rise;
 }else if(leg){
   vec2 foot=joint==7.?steps.xy:steps.zw;
   float bend=1.-smoothstep(.27,.88,p.y);
   p.z+=bend*(foot.y-stepDepth);
   p.y+=foot.x*bend;
 }else if(joint==10.||joint==11.){
   p.z+=abs(p.x)*(.14*sin(time*3.)+.94*act.w);
   p.y+=rise*.61;
 }else if(joint==0.){
   p.y+=rise*smoothstep(.27,1.6,p.y);
 }else if(joint==5.)p.y+=rise+.065*sin(3.1*time+p.x);
 float weight=leg?smoothstep(.34,.84,p.y):1.;
 p.x+=weight*(weightTransfer+smoothstep(.3,1.74,p.y)*sway);
 p.y+=act.w;
 p.z+=stepDepth;
 object=p; shine=finish; color=pigment;
 float neck=1.-smoothstep(.0,.36,abs(p.y-lens.y+.686));
 float contact=smoothstep(.0,.3,p.y);
 shade=(1.-.31*neck)*(.61+.39*contact);
 p.y-=lens.x+(head.w-1.)*.49;
 p.xz=turn(-pose.x)*p.xz;
 norm.xz=turn(-pose.x)*norm.xz;
 p.yz=turn(pose.y)*p.yz;
 norm.yz=turn(pose.y)*norm.yz;
 n=norm;
 gl_Position=vec4(p.xy*lens.z*head.w,-p.z*.25,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 n;
in vec3 color;
in vec3 object;
in float shine;
in float shade;
out vec4 outColor;
void main(){
 if(shine<0.){
   float lighting=length((object.xy-vec2(-.095,-.53))*vec2(.85,.638));
   vec3 backdrop=mix(n,color,smoothstep(0.,1.1,lighting));
   vec2 distanceToFeet=(object.xy-vec2(.035,-.792))*vec2(1.4,7.9);
   float shadow=(1.-smoothstep(.0,1.,length(distanceToFeet)))*.30*object.z;
   outColor=shine<-1.5?vec4(.0,.0,.0,shadow):vec4(backdrop*(1.-shadow),1.);
   return;
 }
 vec3 N=normalize(n);
 vec3 key=normalize(vec3(-.57,.88,.64));
 vec3 edge=normalize(vec3(.72,.5,-.55));
 float diffuse=clamp(dot(N,key)*.65+.43,0.,1.);
 float rim=pow(1.-clamp(N.z,.0,1.),3.);
 float wrap=clamp(dot(edge,N),0.,1.);
 vec3 light=mix(vec3(.52,.465,.576),vec3(1.1,1.072,1.033),diffuse);
 vec3 bounce=vec3(.13,.087,.077)*max(-N.y,0.);
 vec3 base=color*(light+bounce)*shade;
 float spec=pow(max(0.,dot(N,normalize(key+vec3(0.,0.,1.)))),mix(14.,105.,shine));
 vec3 reflectance=vec3(1.,.95,.86)*spec*shine*.68;
 vec3 fill=(.089*rim+.32*wrap*wrap)*vec3(1.,.965,.872);
 vec3 result=base+reflectance+fill;
 if(shine>1.5)result=vec3(1.);
 outColor=vec4(result,1.);
}`;

function allocated<T>(resource: T | null, description: string): T {
  if (resource === null) throw new Error('Could not allocate ' + description);
  return resource;
}

function shaders(gl: WebGL2RenderingContext) {
  const program = allocated(gl.createProgram(), 'dinosaur program');
  const add = (type: number, source: string) => {
    const shader = allocated(gl.createShader(type), 'dinosaur shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  };
  add(gl.VERTEX_SHADER, vertex);
  add(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}
function buffers(gl: WebGL2RenderingContext) {
  const points = allocated(gl.createBuffer(), 'dinosaur vertices');
  const triangles = allocated(gl.createBuffer(), 'dinosaur faces');
  gl.bindBuffer(gl.ARRAY_BUFFER, points);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles);
  let offset = 0;
  for (const [location, width] of [3, 3, 3, 1, 1].entries()) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, width, gl.FLOAT, false, 44, offset);
    offset += width * 4;
  }
  return { points, triangles };
}

function upload(gl: WebGL2RenderingContext, s: Sculpture) {
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(s.vertices), gl.STATIC_DRAW);
  gl.bufferData(
    gl.ELEMENT_ARRAY_BUFFER,
    new Uint32Array(s.indices),
    gl.STATIC_DRAW
  );
}
export function mountStage(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  portrait: boolean
) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const program = shaders(gl);
  if (!program) return null;
  const { points, triangles } = buffers(gl);
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.viewport(0, 0, canvas.width, canvas.height);
  const pose = gl.getUniformLocation(program, 'pose');
  const lens = gl.getUniformLocation(program, 'lens');
  const act = gl.getUniformLocation(program, 'act');
  const steps = gl.getUniformLocation(program, 'steps');
  const head = gl.getUniformLocation(program, 'head');
  const partner = gl.getUniformLocation(program, 'partner');
  let count = 0,
    headScale = 1,
    eyeHeight = 0;
  return {
    sculpt(look: DinosaurParts, happy: boolean) {
      const s = new Sculpture(look, happy);
      headScale = 1 + s.tune('headSize') * 0.03;
      eyeHeight = s.tune('eyeHeight') * 0.019;
      anatomy(s);
      face(s);
      costume(s);
      upload(gl, s);
      count = s.indices.length;
      gl.uniform4f(
        lens,
        portrait ? s.y - 0.09 : 1.411,
        s.y,
        portrait ? 0.843 : 0.559,
        portrait ? 0 : 1
      );
    },
    draw(yaw: number, pitch: number, frame?: Frame) {
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(partner, frame?.partner ?? 0);
      gl.uniform4f(pose, yaw + (frame?.spin ?? 0), pitch, headScale, eyeHeight);
      gl.uniform4f(act, ...(frame?.pose ?? ([0, 0, 0, 0] as const)));
      gl.uniform4f(steps, ...(frame?.step ?? ([0, 0, 0, 0] as const)));
      gl.uniform4f(head, ...(frame?.head ?? ([0, 0, 0, 1] as const)));
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    },
    dispose() {
      gl.deleteBuffer(points);
      gl.deleteBuffer(triangles);
      gl.deleteProgram(program);
    },
  };
}
