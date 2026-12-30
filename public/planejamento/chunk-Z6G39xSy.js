import{n as ie,r as oe}from"./chunk-oks7_lNc.js";import"./main-QVM4SN5O.js";var I=(e,r,a)=>{let v=Math.max(0,Math.min(1,(a-e)/(r-e)));return v*v*(3-2*v)};function J(e,r,a){let v=1.8*a,o=.05*a,b=Math.ceil(2*v/o),x=new Float32Array(b*b).fill(-1/0),y=e.pos;for(let i=0;i<e.idx.length;i+=3){let c=e.idx[i]*3,u=e.idx[i+1]*3,l=e.idx[i+2]*3,m=[y[c]-r[0],y[u]-r[0],y[l]-r[0]],f=[y[c+1]-r[1],y[u+1]-r[1],y[l+1]-r[1]],h=[y[c+2],y[u+2],y[l+2]];if(Math.max(...m)<-v||Math.min(...m)>v||Math.max(...f)<-v||Math.min(...f)>v||Math.max(...h)<r[2]-a)continue;let s=(f[1]-f[2])*(m[0]-m[2])+(m[2]-m[1])*(f[0]-f[2]);if(Math.abs(s)<1e-12)continue;let g=Math.max(0,Math.floor((Math.min(...m)+v)/o)),S=Math.min(b-1,Math.ceil((Math.max(...m)+v)/o)),O=Math.max(0,Math.floor((Math.min(...f)+v)/o)),F=Math.min(b-1,Math.ceil((Math.max(...f)+v)/o));for(let w=O;w<=F;w++)for(let z=g;z<=S;z++){let B=-v+(z+.5)*o,C=-v+(w+.5)*o,E=((f[1]-f[2])*(B-m[2])+(m[2]-m[1])*(C-f[2]))/s,R=((f[2]-f[0])*(B-m[2])+(m[0]-m[2])*(C-f[2]))/s;if(E<-1e-4||R<-1e-4||E+R>1.0001)continue;let D=E*h[0]+R*h[1]+(1-E-R)*h[2];D>x[w*b+z]&&(x[w*b+z]=D)}}let A=(i,c)=>{let u=Math.floor((i+v)/o),l=Math.floor((c+v)/o);return u<0||l<0||u>=b||l>=b?-1/0:x[l*b+u]},L=[],M=[],d=[];for(let i=0;i<b;i++){let c=-v+(i+.5)*o,u=-1/0,l=1/0;for(let m=0;m<b;m++){let f=-v+(m+.5)*o,h=c*c+f*f;if(h>=a*a)continue;let s=r[2]+Math.sqrt(a*a-h),g=x[m*b+i];g!==-1/0&&g>s-6e-4||(u=Math.max(u,f),l=Math.min(l,f))}u-l>=2*o&&(d.push(c),L.push(u+o/2),M.push(l-o/2))}if(d.length<8||d[d.length-1]-d[0]<.8*a)return null;let j=i=>i.map((c,u)=>(i[Math.max(0,u-1)]+2*c+i[Math.min(i.length-1,u+1)])/4),p=j(L),n=j(M),t=i=>c=>{if(c<=d[0])return i[0];if(c>=d[d.length-1])return i[i.length-1];let u=(c-d[0])/o,l=Math.min(i.length-2,Math.floor(u));return i[l]+(i[l+1]-i[l])*Math.min(1,u-l)};return{min:d[0],max:d[d.length-1],arriba:t(p),abajo:t(n),delante:A}}function q(e){let r=e.pos.length/3,a=e.ojos.map(n=>J(e,n.centro,n.radio));if(!a.some(Boolean))return null;let v=(n,t,i)=>{let c=a[n],u=e.ojos[n];if(i[0]=t[0],i[1]=t[1],i[2]=t[2],!c)return 0;let l=u.radio,m=t[0]-u.centro[0],f=t[1]-u.centro[1];if(Math.abs(m)>1.7*l||Math.abs(f)>1.7*l||t[2]<u.centro[2]-.2*l||t[2]<c.delante(m,f)-.008)return 0;let h=c.arriba(m),s=c.abajo(m),g=Math.max(0,h-s),S=s+.24*g,O=I(c.min-.22*l,c.min+.04*l,m)*I(c.max+.22*l,c.max-.04*l,m);if(O<=0)return 0;let F=f,w=0;f>=h?(w=1-I(0,1.25*g+.12*l,f-h),F=f-w*O*(h-S)):f<=s?(w=1-I(0,.8*g+.1*l,s-f),F=f+w*O*(S-s)):(w=1,F=S+(f-S)*(1-O));let z=w*O;if(z<.001)return 0;let B=(m*m+F*F)/(l*l),C=B<1.2?u.centro[2]+l*Math.sqrt(Math.max(0,1.15-B))+.12*l*I(.45,0,B):-1/0;return i[1]=u.centro[1]+F,i[2]=Math.max(t[2],t[2]+(C-t[2])*z),z},o=Float32Array.from(e.pos),b=new Uint8Array(r),x=[0,0,0];for(let n=0;n<r;n++)for(let t=0;t<e.ojos.length;t++)if(v(t,e.pos.subarray(n*3,n*3+3),x)){o[n*3+1]=x[1],o[n*3+2]=x[2],b[n]=1;break}let y=new Int32Array(r),A=/* @__PURE__ */ new Map;for(let n=0;n<r;n++){let t=`${Math.round(e.pos[n*3]*2e5)},${Math.round(e.pos[n*3+1]*2e5)},${Math.round(e.pos[n*3+2]*2e5)}`,i=A.get(t);i===void 0&&A.set(t,i=n),y[n]=i}let L=Float32Array.from(e.nor),M=new Float32Array(r*3);for(let n=0;n<e.idx.length;n+=3){let[t,i,c]=[e.idx[n],e.idx[n+1],e.idx[n+2]];if(!b[t]&&!b[i]&&!b[c])continue;let u=o[i*3]-o[t*3],l=o[i*3+1]-o[t*3+1],m=o[i*3+2]-o[t*3+2],f=o[c*3]-o[t*3],h=o[c*3+1]-o[t*3+1],s=o[c*3+2]-o[t*3+2],g=[l*s-m*h,m*f-u*s,u*h-l*f];for(let S of[t,i,c])for(let O=0;O<3;O++)M[y[S]*3+O]+=g[O]}for(let n=0;n<r;n++){if(!b[n])continue;let t=M.subarray(y[n]*3,y[n]*3+3),i=Math.hypot(t[0],t[1],t[2]);if(i>0)for(let c=0;c<3;c++)L[n*3+c]=t[c]/i}let d=e.mechones,j=Float32Array.from(d.curva),p=[0,0,0];for(let n=0;n<d.n;n++){let t=n*9;for(let i=0;i<e.ojos.length;i++){let c=e.ojos[i],u=a[i],l=c.radio;if(!u)continue;let m=d.curva[t]-c.centro[0],f=d.curva[t+1]-c.centro[1];if(!(m<u.min-.1*l||m>u.max+.1*l||Math.abs(f-u.arriba(m))>.16*l||d.curva[t+2]<c.centro[2])&&!(v(i,d.curva.subarray(t,t+3),p)<.3)){for(let h=0;h<3;h++){let s=d.curva[t+h*3]-d.curva[t],g=d.curva[t+h*3+1]-d.curva[t+1],S=d.curva[t+h*3+2]-d.curva[t+2];j[t+h*3]=p[0]+s,j[t+h*3+1]=p[1]-Math.abs(g)*.7-.25*Math.hypot(s,S)*(h/2),j[t+h*3+2]=p[2]+S*.8}break}}}return{pos:o,nor:L,curva:j}}var Y=`
  vec3 revelar(vec3 c) {
    const float DESDE = 0.82;
    float pico = max(c.r, max(c.g, c.b));
    if (pico < DESDE) return c;
    float d = 1.0 - DESDE, nuevo = 1.0 - d * d / (pico + d - DESDE);
    c *= nuevo / pico;
    return mix(c, vec3(nuevo), 1.0 - 1.0 / (0.12 * (pico - nuevo) + 1.0));
  }`;function P(e){e.fragmentShader=e.fragmentShader.replace(`void main() {`,`${Y}
void main() {`).replace(`#include <tonemapping_fragment>`,`gl_FragColor.rgb = revelar(gl_FragColor.rgb);`)}function V(e,r,a){let o=new e.InstancedBufferGeometry,b=/* @__PURE__ */ new Float32Array(36);for(let n=0;n<=5;n++)for(let t=0;t<2;t++)b.set([n/5,t*2-1,0],(n*2+t)*3);let x=[];for(let n=0;n<5;n++)x.push(n*2,n*2+1,n*2+2,n*2+2,n*2+1,n*2+3);o.setAttribute(`position`,new e.BufferAttribute(b,3)),o.setAttribute(`normal`,new e.BufferAttribute(b,3)),o.setIndex(x);let y=new e.InstancedInterleavedBuffer(r.curva,9);o.setAttribute(`aP0`,new e.InterleavedBufferAttribute(y,3,0)),o.setAttribute(`aP1`,new e.InterleavedBufferAttribute(y,3,3)),o.setAttribute(`aP2`,new e.InterleavedBufferAttribute(y,3,6)),o.setAttribute(`aN`,new e.InstancedBufferAttribute(r.nor,3,!0));let A=new e.InstancedInterleavedBuffer(r.color,6);o.setAttribute(`aC0`,new e.InterleavedBufferAttribute(A,3,0,!0)),o.setAttribute(`aC1`,new e.InterleavedBufferAttribute(A,3,3,!0)),o.setAttribute(`aAncho`,new e.InstancedBufferAttribute(r.ancho,1)),o.setAttribute(`aTramo`,new e.InstancedBufferAttribute(r.tramo??new Uint8Array(r.n).map((n,t)=>t*2654435761>>>26<<2),1)),o.instanceCount=r.n,o.boundingSphere=new e.Sphere(new e.Vector3(0,.1,0),1.6);let L={value:.001},M={value:1},d=new e.MeshStandardMaterial({roughness:.72,metalness:0,side:e.DoubleSide,alphaToCoverage:!0});d.envMapIntensity=1,d.onBeforeCompile=n=>{Object.assign(n.uniforms,a,{uPixel:L,uParte:M}),n.vertexShader=n.vertexShader.replace(`#include <common>`,`#include <common>
        attribute vec3 aP0;
        attribute vec3 aP1;
        attribute vec3 aP2;
        attribute vec3 aN;
        attribute vec3 aC0;
        attribute vec3 aC1;
        attribute float aAncho;
        attribute float aTramo;
        uniform float uPixel;
        uniform float uParte;
        varying vec3 vColorPelo;
        varying vec3 vHebra;
        varying float vLargo;
        varying float vCubre;
        varying float vSuerte;
        varying float vAlto;
        varying float vRaiz;
        vec3 aLineal(vec3 c) { return pow(c, vec3(2.2)); }`).replace(`#include <beginnormal_vertex>`,`
        float t = position.x;
        vec3 p01 = mix(aP0, aP1, t), p12 = mix(aP1, aP2, t);
        vec3 punto = mix(p01, p12, t);
        vec3 hebra = normalize(p12 - p01 + vec3(1e-6));
        vec3 camara = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 ver = punto - camara;
        vec3 lado = normalize(cross(hebra, ver) + vec3(1e-7));
        float minimo = uPixel * -(modelViewMatrix * vec4(punto, 1.0)).z;
        // un pelo largo son varias curvas seguidas: solo la primera tiene ra\xEDz y solo la \xFAltima, punta
        float viene = mod(aTramo, 2.0), sigue = mod(floor(aTramo * 0.5), 2.0);
        float suAncho = aAncho * (1.0 - 0.72 * t * t * (1.0 - sigue));
        float dibujo = max(suAncho, minimo * 1.15);
        // son menos pelos de los que hay de verdad: de lejos cada uno tapa por varios, y m\xE1s en la silueta, donde se miran muchos a la vez de canto
        float canto = 1.0 - abs(dot(normalize(aN), normalize(ver)));
        vCubre = min(1.0, (2.1 + 5.0 * canto * canto) * suAncho / dibujo);
        punto += lado * position.y * dibujo * 0.5;
        vLargo = mix(mix(t, 0.75 * t, sigue), mix(mix(0.75, 1.0, t), 0.75, sigue), viene);
        // abajo, entre los dem\xE1s pelos, llega menos luz: a uno corto, m\xE1s que a uno largo, que va tumbado por encima
        vRaiz = mix(0.42, 0.85, max(viene, sigue));
        vSuerte = fract(sin(floor(aTramo * 0.25) * 12.9898) * 43758.5453);
        // en equipos flojos se dibuja solo una parte
        if (vSuerte > uParte) punto = vec3(0.0, -9.0, 0.0);
        vAlto = punto.y;
        vHebra = normalMatrix * hebra;
        vColorPelo = mix(aLineal(aC0), aLineal(aC1), mix(smoothstep(0.0, 0.75, t), t, max(viene, sigue)));
        // la luz le llega como a la piel de la que sale, y algo por el lado que ense\xF1a
        vec3 deFrente = normalize(-ver - hebra * dot(-ver, hebra));
        vec3 objectNormal = normalize(aN + 0.35 * deFrente);`).replace(`#include <begin_vertex>`,`vec3 transformed = punto;`),n.fragmentShader=n.fragmentShader.replace(`#include <common>`,`#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying vec3 vColorPelo;
        varying vec3 vHebra;
        varying float vLargo;
        varying float vCubre;
        varying float vSuerte;
        varying float vAlto;
        varying float vRaiz;`).replace(`#include <map_fragment>`,`
        if (vAlto > uNivel || uArcilla > 0.5) discard;
        diffuseColor.rgb = vColorPelo * mix(vRaiz, 1.0, smoothstep(0.0, 0.65, vLargo));
        diffuseColor.a = vCubre * (1.0 - smoothstep(0.82, 1.0, vLargo) * 0.6) * (1.0 - uArcilla);`).replace(`#include <normal_fragment_begin>`,`vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;`).replace(`#include <lights_fragment_end>`,`#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        {
          vec3 H = normalize(vHebra), V = normalize(vViewPosition);
          vec3 brillo = vec3(0.0);
          for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
            vec3 M = normalize(directionalLights[i].direction + V);
            float da = max(0.0, dot(normal, directionalLights[i].direction) + 0.25);
            float corre = (vSuerte - 0.5) * 0.16;
            float a = dot(normalize(H + normal * (corre - 0.06)), M), b = dot(normalize(H + normal * (corre + 0.1)), M);
            float uno = smoothstep(-1.0, 0.0, a) * pow(max(0.0, 1.0 - a * a), 45.0);
            float dos = smoothstep(-1.0, 0.0, b) * pow(max(0.0, 1.0 - b * b), 9.0);
            brillo += directionalLights[i].color * da * (vec3(0.014) * uno + diffuseColor.rgb * 0.15 * dos);
          }
          // nada de brillo de superficie: un pelo no es un plano
          reflectedLight.directSpecular = brillo * smoothstep(0.1, 0.7, vLargo);
          reflectedLight.indirectSpecular *= 0.12;
        }
        #endif`),P(n)};let j=new e.Mesh(o,d);j.receiveShadow=!0;let p=X(e);return j.add(p),{malla:j,pixel(n,t){L.value=2*Math.tan(t*Math.PI/360)/n},parte(n){M.value=n},curvas(n){y.array=n,y.needsUpdate=!0},liberar(){o.dispose(),d.dispose(),p.geometry.dispose(),p.material.dispose()}}}function X(e){let r=new e.BufferGeometry,a=[-1,-1,0,3,-1,0,-1,3,0];r.setAttribute(`position`,new e.BufferAttribute(new Float32Array([...a,...a,...a,...a]),3));let v=new e.ShaderMaterial({vertexShader:`void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,fragmentShader:`void main() { gl_FragColor = vec4(1.0); }`,transparent:!0,depthTest:!1,depthWrite:!1,toneMapped:!1,blending:e.CustomBlending,blendEquation:e.AddEquation,blendSrc:e.ZeroFactor,blendDst:e.OneFactor,blendSrcAlpha:e.DstAlphaFactor,blendDstAlpha:e.OneFactor}),o=new e.Mesh(r,v);return o.frustumCulled=!1,o.renderOrder=-5,o}function Q(e){let r=e>>>0||1;return()=>{r=r+1831565813>>>0;let a=Math.imul(r^r>>>15,1|r);return a=a+Math.imul(a^a>>>7,61|a)^a,((a^a>>>14)>>>0)/4294967296}}var _=100*Math.PI/180;function U(e,r=512,a=7){let v=document.createElement(`canvas`);v.width=v.height=r;let o=v.getContext(`2d`),b=o.createImageData(r,r),x=Q(a),y=Math.asin(Math.min(.95,e.iris/e.radio)),A=1440,L=t=>{let i=new Float32Array(A);for(let[c,u]of t){let l=Array.from({length:c},()=>x()*2-1);for(let m=0;m<A;m++){let f=m/A*c,h=Math.floor(f),s=f-h;i[m]+=u*(l[h%c]*(1-s)+l[(h+1)%c]*s)}}return i},M=L([[26,.22],[70,.36],[180,.42],[420,.3]]),d=L([[20,.26],[54,.34],[150,.42],[380,.34]]),j=Array.from({length:4096},()=>x()),p=(t,i)=>{let c=(t%64+64)%64,u=(i%64+64)%64,l=Math.floor(c),m=Math.floor(u),f=c-l,h=u-m,s=(g,S)=>j[(m+S)%64*64+(l+g)%64];return(1-h)*((1-f)*s(0,0)+f*s(1,0))+h*((1-f)*s(0,1)+f*s(1,1))},n=(t,i,c)=>{let u=Math.max(0,Math.min(1,(c-t)/(i-t)));return u*u*(3-2*u)};for(let t=0;t<r;t++)for(let i=0;i<r;i++){let c=(i+.5)/r-.5,u=(t+.5)/r-.5,l=Math.hypot(c,u)*2,m=Math.atan2(u,c),f=[0,0,0];if(l<.5){let h=l/.5,s=(Math.floor((m+Math.PI)/(2*Math.PI)*A+2.5*Math.sin(h*8))%A+A)%A,g=n(e.pupila,1,h),S=M[s]*(1-g)+d[s]*g,O=Math.exp(-(((h-(e.pupila+.13+.03*M[s]))/.09)**2)),F=(1+.42*S*(1-.25*g)+.2*O)*(1-.66*n(.8,1,h))*(.5+.5*n(e.pupila-.01,e.pupila+.12,h)),w=1-n(e.pupila-.03,e.pupila+.025,h);for(let z=0;z<3;z++)f[z]=(e.dentro[z]*(1-g)+e.fuera[z]*g)*1.1*F*(1-w)+5*w}else{let s=(y+(l-.5)/.5*(_-y))/y,g=n(1.15,2.5,s),S=.5*(p(i*.05,t*.05)+p(i*.13+9,t*.13)),O=.55*Math.exp(-((s-1)/.075)),F=[e.blanco[0]*(1-.02*g),e.blanco[1]*(1-(.08+.05*S)*g),e.blanco[2]*(1-(.1+.05*S)*g)];for(let w=0;w<3;w++)f[w]=F[w]*(1-O)+e.fuera[w]*.7*O}for(let h=0;h<3;h++)b.data[(t*r+i)*4+h]=f[h];b.data[(t*r+i)*4+3]=255}o.putImageData(b,0,0),o.lineCap=`round`;for(let t=0;t<30;t++){let c=((t%2?1:-1)>0?0:Math.PI)+(x()-.5)*1.1,u=r*.42;o.strokeStyle=`rgba(160,54,46,${.05+.1*x()})`,o.lineWidth=r*(.001+.002*x()),o.beginPath(),o.moveTo(r/2+u*Math.cos(c),r/2+u*Math.sin(c));let l=r*(.285+.06*x());for(;u>l;)u-=r*.008,c+=(x()-.5)*.07,o.lineTo(r/2+u*Math.cos(c),r/2+u*Math.sin(c));o.stroke()}return v}var N=(e,r)=>{let a=Math.sqrt(e*e-r*r);return{limbo:a,plano:a-.07*r,cornea:r*1.34}};function W(e,r){let{limbo:o,cornea:b}=N(e,r),x=[],y=[],A=[],L=Math.sqrt(b*b-r*r),M=Math.asin(r/e);for(let d=0;d<=44;d++){let j=d/44,p,n,t,i;if(j<=.5)p=r*(j/.5),n=o+Math.sqrt(b*b-p*p)-L,t=p/b,i=Math.sqrt(1-t*t);else{let u=M+((j-.5)/.5)**1.4*(_-M);p=e*Math.sin(u),n=e*Math.cos(u),t=Math.sin(u),i=Math.cos(u)}let c=p/r;if(c>.82&&c<1.22&&j<.9){let u=(c-.82)/.4,l=u*u*(3-2*u),m=Math.min(1,p/b),f=Math.min(1,p/e);t=m*(1-l)+f*l,i=Math.sqrt(1-t*t)}for(let u=0;u<=56;u++){let l=u/56*2*Math.PI;if(x.push(p*Math.cos(l),p*Math.sin(l),n),y.push(t*Math.cos(l),t*Math.sin(l),i),d<44&&u<56){let m=d*57+u;A.push(m,m+56+1,m+1,m+1,m+56+1,m+56+2)}}}return{pos:Float32Array.from(x),nor:Float32Array.from(y),idx:Uint32Array.from(A)}}function G(e){let r=Math.hypot(e[0],e[1],e[2])||1,a=[e[0]/r,e[1]/r,e[2]/r],v=Math.hypot(a[2],a[0])||1,o=[a[2]/v,0,-a[0]/v],b=[a[1]*o[2]-a[2]*o[1],a[2]*o[0]-a[0]*o[2],a[0]*o[1]-a[1]*o[0]];return[...o,...b,...a]}var T=14275272;var $=async(e,r,a,v)=>{let o=await createImageBitmap(r,a?void 0:{colorSpaceConversion:`none`,premultiplyAlpha:`none`}),b=new e.Texture(o);return b.flipY=!1,b.colorSpace=a?e.SRGBColorSpace:e.NoColorSpace,b.generateMipmaps=!0,b.minFilter=e.LinearMipmapLinearFilter,b.anisotropy=v,b.needsUpdate=!0,b};async function _e(e,r,a,v,o){let b=Math.min(8,r.capabilities.getMaxAnisotropy()),[x,y]=await Promise.all([$(e,a.color,!0,b),a.normal?$(e,a.normal,!1,b):null]),A=new e.Group,L=[x];y&&L.push(y);let M=new e.BufferGeometry;M.setAttribute(`position`,new e.BufferAttribute(a.pos,3)),M.setAttribute(`normal`,new e.BufferAttribute(a.nor,3)),M.setAttribute(`uv`,new e.BufferAttribute(a.uv,2)),M.setAttribute(`aPelo`,new e.BufferAttribute(a.pelo,1)),M.setAttribute(`aBarba`,new e.BufferAttribute(a.barba,1)),M.setAttribute(`aLuz`,new e.BufferAttribute(a.luz,1)),M.setAttribute(`aFin`,new e.BufferAttribute(a.fin,1)),M.setIndex(new e.BufferAttribute(a.idx,1)),M.computeBoundingSphere(),M.computeBoundingBox();let d=oe(e,M,a.idx,a.pos,a.nor,a.canon,a.canonN);L.push(M);let j=M.boundingBox,p={uArcilla:{value:0},uTierra:{value:new e.Color(T)},uNivel:{value:o?9:j.min.y},uPaso:{value:0}},n=new e.MeshPhysicalMaterial({map:x,normalMap:y,normalMapType:y?e.ObjectSpaceNormalMap:e.TangentSpaceNormalMap,roughness:.52,metalness:0,ior:1.4,specularIntensity:.7,side:e.FrontSide,transparent:!0});n.onBeforeCompile=s=>{s.vertexShader=s.vertexShader.replace(`#include <common>`,`#include <common>
        attribute float aPelo;
        attribute float aBarba;
        attribute float aLuz;
        attribute float aFin;
        varying float vPelo;
        varying float vBarba;
        varying float vLuz;
        varying float vAlto;
        varying float vFin;`).replace(`#include <begin_vertex>`,`#include <begin_vertex>
        vPelo = aPelo; vBarba = aBarba; vLuz = aLuz; vAlto = position.y; vFin = aFin;`),s.fragmentShader=s.fragmentShader.replace(`#include <common>`,`#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying float vPelo;
        varying float vBarba;
        varying float vLuz;
        varying float vAlto;
        varying float vFin;`).replace(`#include <map_fragment>`,`
        float sube = vAlto - uNivel;
        if (sube > 0.0) discard;
        #include <map_fragment>
        float esPelo = clamp(max(vPelo, vBarba * 0.75), 0.0, 1.0);
        // debajo de los mechones, la sombra que se hacen entre ellos
        diffuseColor.rgb *= 1.0 - 0.42 * smoothstep(0.5, 0.95, vPelo);
        diffuseColor.rgb = mix(diffuseColor.rgb, uTierra, uArcilla);
        // el busto no acaba en un corte: se deshace por los hombros
        diffuseColor.a = smoothstep(0.0, 1.0, vFin);
        if (diffuseColor.a < 0.004) discard;`).replace(`#include <roughnessmap_fragment>`,`
        float roughnessFactor = mix(mix(roughness, 0.62, esPelo), 0.72, uArcilla);`).replace(`#include <emissivemap_fragment>`,`#include <emissivemap_fragment>
        totalEmissiveRadiance += uAcento * exp(-abs(sube) * 46.0) * 1.6 * step(uNivel, 4.0);`).replace(`#include <lights_physical_pars_fragment>`,ee(e.ShaderChunk.lights_physical_pars_fragment)).replace(`#include <aomap_fragment>`,`#include <aomap_fragment>
        // los huecos (cuencas, aletas de la nariz, detr\xE1s de las orejas) reciben menos luz de alrededor; en la piel, adem\xE1s, se ti\xF1e de rojo
        // (en la piel a medias: la foto ya trae parte de esa sombra)
        vec3 hueco = pow(vec3(max(vLuz, 0.02)), mix(vec3(0.86, 1.0, 1.03), vec3(1.0), max(uArcilla, esPelo)) * mix(0.5, 1.0, uArcilla));
        reflectedLight.indirectDiffuse *= hueco;
        reflectedLight.directDiffuse *= mix(vec3(1.0), hueco, 0.35);
        // y el brillo: en los huecos no entra, y en el pelo y la barba lo ponen los mechones
        float brilla = vLuz * vLuz * mix(1.0 - 0.85 * esPelo, 1.0, uArcilla);
        reflectedLight.indirectSpecular *= brilla;
        reflectedLight.directSpecular *= brilla;`),Object.assign(s.uniforms,p),ie(s,v,!1),P(s)};let t=new e.Mesh(M,n);t.castShadow=t.receiveShadow=!0,A.add(t),L.push(n);let i=a.ojos.map((s,g)=>te(e,s,g,b,p,L));A.add(...i);let c=V(e,a.mechones,p);A.add(c.malla),L.push({dispose:()=>c.liberar()});let u,l=s=>{let g=M.getAttribute(`position`),S=M.getAttribute(`normal`);g.array=s?s.pos:a.pos,S.array=s?s.nor:a.nor,g.needsUpdate=S.needsUpdate=!0,c.curvas(s?s.curva:a.mechones.curva)},m=p.uNivel.value,f=0,h=0;return{grupo:A,piel:t,S:d,medida:(s,g)=>c.pixel(s,g),pelos:s=>c.parte(s),ojos(s){return s&&u===void 0&&(u=q(a)),s&&!u?!1:(l(s?u:null),!0)},arcilla(s){h=s?1:0,o&&(p.uArcilla.value=f=h)},posar(s){let[g,S]=[p.uNivel.value,p.uArcilla.value];return p.uNivel.value=9,s&&(p.uArcilla.value=0),()=>{p.uNivel.value=g,p.uArcilla.value=S}},cuadro(s){if(m<j.max.y+.2&&(m+=s*(m<-.75?1.5:.82),p.uNivel.value=m>=j.max.y+.2?9:m),f!==h){let g=s*3.2;f=Math.abs(h-f)<=g?h:f+Math.sign(h-f)*g,p.uArcilla.value=f*f*(3-2*f)}},liberar(){for(let s of L)s.dispose()}}}function ee(e){let r=`reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );`;return e.includes(r)?e.replace(r,`
    vec3 ancho = vec3(0.34, 0.13, 0.07) * (1.0 - clamp(max(vPelo, uArcilla), 0.0, 1.0));
    float nl = dot(geometryNormal, directLight.direction);
    vec3 entra = clamp((nl + ancho) / ((1.0 + ancho) * (1.0 + ancho)), 0.0, 1.0);
    reflectedLight.directDiffuse += entra * directLight.color * diffuseBRDF * (1.0 - F);`):e}function te(e,r,a,v,o,b){let x=W(r.radio,r.iris),y=new e.BufferGeometry;y.setAttribute(`position`,new e.BufferAttribute(x.pos,3)),y.setAttribute(`normal`,new e.BufferAttribute(x.nor,3)),y.setAttribute(`aLuz`,new e.BufferAttribute(r.luz,1)),y.setIndex(new e.BufferAttribute(x.idx,1));let A=new e.CanvasTexture(U(r,512,7+a*31));A.flipY=!1,A.colorSpace=e.SRGBColorSpace,A.anisotropy=v;let{plano:L}=N(r.radio,r.iris),M=n=>n.toFixed(6),d=new e.MeshPhysicalMaterial({map:A,roughness:.4,metalness:0,specularIntensity:.25,clearcoat:1,clearcoatRoughness:.035});d.onBeforeCompile=n=>{Object.assign(n.uniforms,o),n.vertexShader=n.vertexShader.replace(`#include <common>`,`#include <common>
        attribute float aLuz;
        varying float vLuz;
        varying float vAlto;
        varying vec3 vOjo;
        varying vec3 vOjoN;
        varying vec3 vOjoV;`).replace(`#include <uv_vertex>`,``).replace(`#include <begin_vertex>`,`#include <begin_vertex>
        vLuz = aLuz;
        vAlto = (modelMatrix * vec4(position, 1.0)).y;
        vOjo = position;
        vOjoN = normal;
        vOjoV = position - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;`),n.fragmentShader=n.fragmentShader.replace(`#include <common>`,`#include <common>
        uniform float uArcilla;
        uniform vec3 uTierra;
        uniform float uNivel;
        varying float vLuz;
        varying float vAlto;
        varying vec3 vOjo;
        varying vec3 vOjoN;
        varying vec3 vOjoV;`).replace(`#include <map_fragment>`,`
        if (vAlto > uNivel) discard;
        const float IRIS = ${M(r.iris)};
        float lejosEje = length(vOjo.xy);
        // por la c\xF3rnea: el rayo se dobla y llega al plano del iris
        vec3 doblado = refract(normalize(vOjoV), normalize(vOjoN), 0.75);
        vec2 q = (vOjo.xy + doblado.xy * ((${M(L)} - vOjo.z) / min(doblado.z, -0.08))) / IRIS;
        q *= min(1.0, 0.985 / max(length(q), 1e-4));
        vec3 iris = texture2D(map, 0.5 + vec2(q.x, -q.y) * 0.25).rgb;
        // la luz que entra por arriba se recoge abajo
        iris *= 1.0 - 0.28 * q.y;
        float ang = atan(lejosEje, vOjo.z);
        float ro = 0.5 + 0.5 * (ang - ${M(Math.asin(r.iris/r.radio))}) / ${M(_-Math.asin(r.iris/r.radio))};
        vec2 haciaFuera = vOjo.xy / max(lejosEje, 1e-5);
        vec3 blanco = texture2D(map, 0.5 + 0.5 * max(ro, 0.505) * vec2(haciaFuera.x, -haciaFuera.y)).rgb;
        float esIris = 1.0 - smoothstep(0.95, 1.03, lejosEje / IRIS);
        diffuseColor.rgb = mix(mix(blanco, iris, esIris), uTierra, uArcilla * 0.94);`).replace(`#include <aomap_fragment>`,`#include <aomap_fragment>
        // la sombra de los p\xE1rpados, que en la carne sale rojiza
        float hueco = smoothstep(0.02, 0.95, vLuz);
        vec3 tapa = mix(mix(vec3(0.42, 0.34, 0.31), vec3(0.2), uArcilla), vec3(1.0), smoothstep(0.08, 0.92, vLuz));
        reflectedLight.indirectDiffuse *= tapa;
        reflectedLight.directDiffuse *= tapa;
        reflectedLight.indirectSpecular *= hueco;
        reflectedLight.directSpecular *= hueco;
        // del reflejo de la sala, solo las ventanas: el resto es un velo gris que apaga el iris
        clearcoatSpecularIndirect = max(vec3(0.0), clearcoatSpecularIndirect - 0.03) * 1.3 * smoothstep(0.12, 0.75, vLuz) * (1.0 - uArcilla);
        clearcoatSpecularDirect *= smoothstep(0.12, 0.6, vLuz) * (1.0 - uArcilla);`),P(n)};let j=new e.Mesh(y,d);j.receiveShadow=!0;let p=G(r.mira);return j.matrixAutoUpdate=!1,j.matrix.set(p[0],p[3],p[6],r.centro[0],p[1],p[4],p[7],r.centro[1],p[2],p[5],p[8],r.centro[2],0,0,0,1),b.push(y,A,d),j}export{_e as montarBusto};