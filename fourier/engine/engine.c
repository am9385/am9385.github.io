/* engine.c: the voice model of the page, written for WebAssembly.
   sound (48,000 samples a second) -> Fourier transform of 20 ms windows -> DPDFNet decides how much of each
   frequency is voice -> inverse transform -> sound. The network is DPDFNet-2 48 kHz HR by Ceva (Apache 2.0). */
#include <wasm_simd128.h>
typedef float f; typedef v128_t v; typedef unsigned u;
#ifdef FAST
#define MADD(a,b,c) wasm_f32x4_relaxed_madd(a,b,c)
#else
#define MADD(a,b,c) wasm_f32x4_add(wasm_f32x4_mul(a,b),c)
#endif
#define LD wasm_v128_load
#define ST wasm_v128_store
#define S1 wasm_f32x4_splat
#define ADD wasm_f32x4_add
#define SUB wasm_f32x4_sub
#define MUL wasm_f32x4_mul
static inline f hsum(v s){ return wasm_f32x4_extract_lane(s,0)+wasm_f32x4_extract_lane(s,1)+wasm_f32x4_extract_lane(s,2)+wasm_f32x4_extract_lane(s,3); }
extern unsigned char __heap_base; static u top;
__attribute__((export_name("alloc"))) void *alloc(u n){ if(!top) top=((u)&__heap_base+63)&~63u; u p=top; top=(top+n+63)&~63u; u have=__builtin_wasm_memory_size(0)*65536u; if(top>have) if(__builtin_wasm_memory_grow(0,(top-have+65535)/65536)==(unsigned long)-1) __builtin_trap(); return (void*)p; }
__attribute__((export_name("mark"))) u mark(void){ return top; }
__attribute__((export_name("release"))) void release(u m){ top=m; }
void *memset(void *d,int c,unsigned long n){ unsigned char *p=d; while(n--) *p++=c; return d; }
void *memcpy(void *d,const void *s,unsigned long n){ unsigned char *p=d; const unsigned char *q=s; while(n>=16){ ST(p,LD(q)); p+=16;q+=16;n-=16; } while(n--) *p++=*q++; return d; }

/* ---------- small mathematics ---------- */
static inline v vexp(v x){ x=wasm_f32x4_pmin(wasm_f32x4_pmax(x,S1(-87.f)),S1(87.f)); v n=wasm_f32x4_nearest(MUL(x,S1(1.44269504f))); v r=SUB(SUB(x,MUL(n,S1(.693359375f))),MUL(n,S1(-2.12194440e-4f)));
  v p=S1(1.9875691500e-4f); p=MADD(p,r,S1(1.3981999507e-3f)); p=MADD(p,r,S1(8.3334519073e-3f)); p=MADD(p,r,S1(4.1665795894e-2f)); p=MADD(p,r,S1(1.6666665459e-1f)); p=MADD(p,r,S1(.5f)); p=MADD(MUL(p,r),r,ADD(r,S1(1.f)));
  return MUL(p,wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(n),wasm_i32x4_splat(127)),23)); }
static inline v vsig(v x){ v one=S1(1.f); return wasm_f32x4_div(one,ADD(one,vexp(wasm_f32x4_neg(x)))); }
static inline v vtanh(v x){ v one=S1(1.f); return SUB(one,wasm_f32x4_div(S1(2.f),ADD(one,vexp(ADD(x,x))))); }
static double dsin(double x){ const double P=3.14159265358979323846; x-=2*P*__builtin_floor(x/(2*P)+.5); if(x>P/2)x=P-x; if(x<-P/2)x=-P-x; double z=x*x,t=x,s=x; for(int i=1;i<12;i++){ t*=-z/((2*i)*(2*i+1)); s+=t; } return s; }
static f fexp(f x){ return wasm_f32x4_extract_lane(vexp(S1(x)),0); }
static f flog(f x){ union{f a;int i;}q={x}; int e=(q.i>>23)-127; q.i=(q.i&0x7fffff)|0x3f800000; f m=q.a; if(m>1.41421356f){m*=.5f;e++;} f y=(m-1)/(m+1),z=y*y; return 2*y*(1+z*(.333333333f+z*(.2f+z*(.142857143f+z*.111111111f))))+e*.693147181f; }

/* ---------- matrices: weights are stored in panels of 8 columns ---------- */
typedef struct { int k,n; f *p; } Mat;
static const f *w;                                     /* next weight to read */
static const f *take(int n){ const f *q=w; w+=n; return q; }
static f *copy(int n){ f *d=alloc(n*4+32); const f *s=take(n); for(int i=0;i<n;i++) d[i]=s[i]; for(int i=n;i<n+8;i++) d[i]=0; return d; }
static Mat mat(int k,int n){ Mat m={k,n,0}; int c=(n+7)/8; m.p=alloc(c*8*k*4); const f *s=take(k*n); for(int j=0;j<c;j++) for(int i=0;i<k;i++) for(int l=0;l<8;l++) m.p[(j*k+i)*8+l]= j*8+l<n ? s[i*n+j*8+l] : 0; return m; }
/* C[rows][n] = A[rows][k] * M  (or += when add) */
static void mul(const f *a,int la,Mat m,f *c,int lc,int rows,int add){
  int k=m.k,N=m.n; f tail[4][8] __attribute__((aligned(16)));
  for(int j=0;j<N;j+=8){ const f *b=m.p+j*k; int full=N-j>=8;
    for(int r=0;r<rows;r+=4){ int h=rows-r<4?rows-r:4; const f *x0=a+r*la,*x1=h>1?x0+la:x0,*x2=h>2?x0+2*la:x0,*x3=h>3?x0+3*la:x0;
      v s0=S1(0),s1=s0,s2=s0,s3=s0,s4=s0,s5=s0,s6=s0,s7=s0;
      if(h==4) for(int i=0;i<k;i++){ v p=LD(b+i*8),q=LD(b+i*8+4),x; x=wasm_v128_load32_splat(x0+i); s0=MADD(x,p,s0); s1=MADD(x,q,s1); x=wasm_v128_load32_splat(x1+i); s2=MADD(x,p,s2); s3=MADD(x,q,s3); x=wasm_v128_load32_splat(x2+i); s4=MADD(x,p,s4); s5=MADD(x,q,s5); x=wasm_v128_load32_splat(x3+i); s6=MADD(x,p,s6); s7=MADD(x,q,s7); }
      else if(h==1){ int i=0; v t0=S1(0),t1=t0; for(;i+1<k;i+=2){ v x=wasm_v128_load32_splat(x0+i),y=wasm_v128_load32_splat(x0+i+1); s0=MADD(x,LD(b+i*8),s0); s1=MADD(x,LD(b+i*8+4),s1); t0=MADD(y,LD(b+i*8+8),t0); t1=MADD(y,LD(b+i*8+12),t1); } if(i<k){ v x=wasm_v128_load32_splat(x0+i); s0=MADD(x,LD(b+i*8),s0); s1=MADD(x,LD(b+i*8+4),s1); } s0=ADD(s0,t0); s1=ADD(s1,t1); }
      else for(int i=0;i<k;i++){ v p=LD(b+i*8),q=LD(b+i*8+4),x; x=wasm_v128_load32_splat(x0+i); s0=MADD(x,p,s0); s1=MADD(x,q,s1); x=wasm_v128_load32_splat(x1+i); s2=MADD(x,p,s2); s3=MADD(x,q,s3); x=wasm_v128_load32_splat(x2+i); s4=MADD(x,p,s4); s5=MADD(x,q,s5); }
      v s[8]={s0,s1,s2,s3,s4,s5,s6,s7};
      for(int q=0;q<h;q++){ f *d=c+(r+q)*lc+j; if(full){ if(add){ ST(d,ADD(LD(d),s[2*q])); ST(d+4,ADD(LD(d+4),s[2*q+1])); } else { ST(d,s[2*q]); ST(d+4,s[2*q+1]); } }
        else { ST(tail[q],s[2*q]); ST(tail[q]+4,s[2*q+1]); for(int l=0;l<N-j;l++) d[l]=add?d[l]+tail[q][l]:tail[q][l]; } }
    } } }
static void relub(f *x,const f *b,int rows,int n,int ld){ v z=S1(0); for(int r=0;r<rows;r++) for(int i=0;i<n;i+=4) ST(x+r*ld+i,wasm_f32x4_pmax(z,ADD(LD(x+r*ld+i),b?LD(b+i):z))); }

/* ---------- layers ---------- */
typedef struct { int n; Mat W,R; const f *bw,*br; } Gru;
static Gru gru(int n){ Gru g; g.n=n; g.W=mat(n,3*n); g.R=mat(n,3*n); g.bw=copy(3*n); g.br=copy(3*n); return g; }
static f *ta,*tb;                                      /* work space for one step */
static void step(Gru *g,const f *x,int lx,f *h,int lh,f *o,int lo,int rows){ int n=g->n; mul(x,lx,g->W,ta,3*n,rows,0); mul(h,lh,g->R,tb,3*n,rows,0); v one=S1(1.f);
  for(int r=0;r<rows;r++){ const f *a=ta+r*3*n,*b=tb+r*3*n; f *hh=h+r*lh,*oo=o+r*lo;
    for(int i=0;i<n;i+=4){ v R=vsig(ADD(ADD(LD(a+i),LD(g->bw+i)),ADD(LD(b+i),LD(g->br+i)))),Z=vsig(ADD(ADD(LD(a+n+i),LD(g->bw+n+i)),ADD(LD(b+n+i),LD(g->br+n+i))));
      v C=vtanh(ADD(ADD(LD(a+2*n+i),LD(g->bw+2*n+i)),MUL(R,ADD(LD(b+2*n+i),LD(g->br+2*n+i))))); v H=ADD(MUL(SUB(one,Z),C),MUL(Z,LD(hh+i))); ST(hh+i,H); ST(oo+i,H); } } }
typedef struct { int g,i,o; Mat m[32]; const f *b; } Gl;
static Gl gl(int g,int i,int o){ Gl l; l.g=g;l.i=i;l.o=o; for(int k=0;k<g;k++) l.m[k]=mat(i,o); l.b=copy(g*o); return l; }
static void glrun(Gl *l,const f *x,f *y,int T,int relu){ int I=l->g*l->i,O=l->g*l->o; for(int k=0;k<l->g;k++) mul(x+k*l->i,I,l->m[k],y+k*l->o,O,T,0); if(relu) relub(y,l->b,T,O,O); else for(int t=0;t<T;t++) for(int i=0;i<O;i++) y[t*O+i]+=l->b[i]; }
typedef struct { const f *d; Mat p; const f *b; } Sep;  /* 1x3 per channel, then 1x1 */
static Sep sep(void){ Sep s; s.d=copy(192); s.p=mat(64,64); s.b=copy(64); return s; }
static void dwc(const f *d,const f *x,int F,int st,f *y,int G,int ly){ for(int o=0;o<G;o++){ int c=o*st; const f *a=c>0?x+(c-1)*64:0,*b=x+c*64,*e=c+1<F?x+(c+1)*64:0; f *q=y+o*ly;
  for(int i=0;i<64;i+=4){ v s=MUL(LD(d+64+i),LD(b+i)); if(a) s=MADD(LD(d+i),LD(a+i),s); if(e) s=MADD(LD(d+128+i),LD(e+i),s); ST(q+i,s); } } }
static f *tc;
static void seprun(Sep *s,const f *x,int F,int st,f *y,int G,int T){ for(int t=0;t<T;t++){ dwc(s->d,x+t*F*64,F,st,tc,G,64); mul(tc,64,s->p,y+t*G*64,64,G,0); relub(y+t*G*64,s->b,G,64,64); } }
typedef struct { Gru a,b; Mat fw; const f *fb,*l1,*c1; Gru t; Mat f2; const f *b2,*l2,*c2; } Block;
static Block block(void){ Block b; b.a=gru(64); b.b=gru(64); b.fw=mat(128,64); b.fb=copy(64); b.l1=copy(64); b.c1=copy(64); b.t=gru(64); b.f2=mat(64,64); b.b2=copy(64); b.l2=copy(64); b.c2=copy(64); return b; }
static void addnorm(f *x,f *y,const f *b,const f *g,const f *c,int rows){ for(int r=0;r<rows;r++,x+=64,y+=64){ v s=S1(0); for(int i=0;i<64;i+=4){ v q=ADD(LD(y+i),LD(b+i)); ST(y+i,q); s=ADD(s,q); } f m=(hsum(s))/64; v M=S1(m); s=S1(0); for(int i=0;i<64;i+=4){ v q=SUB(LD(y+i),M); s=MADD(q,q,s); }
  f d=1/__builtin_sqrtf((hsum(s))/64+1e-5f); v D=S1(d); for(int i=0;i<64;i+=4) ST(x+i,ADD(LD(x+i),MADD(MUL(SUB(LD(y+i),M),D),LD(g+i),LD(c+i)))); } }
static f *bi,*by,*bx;
static void blockrun(Block *b,f *x,f *h,int T,int F){            /* x[T][F][64] */
  for(int i=0;i<T*128;i++) by[i]=0; f *h1=by,*h2=by+T*64;
  for(int q=0;q<F;q++){ step(&b->a,x+q*64,F*64,h1,64,bi+q*128,F*128,T); step(&b->b,x+(F-1-q)*64,F*64,h2,64,bi+(F-1-q)*128+64,F*128,T); }
  mul(bi,128,b->fw,bx,64,T*F,0); addnorm(x,bx,b->fb,b->l1,b->c1,T*F);
  for(int t=0;t<T;t++) step(&b->t,x+t*F*64,64,h,64,bi+t*F*64,64,F);
  mul(bi,64,b->f2,bx,64,T*F,0); addnorm(x,bx,b->b2,b->l2,b->c2,T*F); }

/* ---------- the network ---------- */
#define TM 32                                           /* frames in one go */
static Mat e0m,c0a,c0b,k2; static const f *e0b,*pw3[4],*pb3[4],*ow,*ob,*k1,*k2b,*start; static Mat c0p; static const f *c0pb; static Sep es[3],c1s; static Block be[2],bd[2]; static Gl fe,fd,gi,go,di,dz,fx,fi,fs,fo; static Gru g0,d0,d1,f0,f1; static const f *ud[3][3]; static Mat up[3]; static const f *ub[3];
static f *E0,*E1,*E2,*E3,*C0,*C1,*X3,*A,*B,*Y0,*Y1,*Y2,*G9,*em,*emb; static f st_e[2][40*64],st_d[2][48*64],st_g[5][256];
__attribute__((export_name("init"))) void init(const f *weights){ w=weights; e0m=mat(9,64); e0b=copy(64); for(int i=0;i<3;i++) es[i]=sep(); c0a=mat(9,32); c0b=mat(9,32); c0p=mat(64,64); c0pb=copy(64); c1s=sep(); for(int i=0;i<2;i++) be[i]=block(); for(int i=0;i<2;i++) bd[i]=block();
  fe=gl(32,80,16); fd=gl(32,96,16); gi=gl(16,64,16); g0=gru(256); go=gl(16,16,32); di=gl(16,32,16); d0=gru(256); d1=gru(256); dz=gl(16,16,32); fx=gl(32,16,80); for(int i=0;i<4;i++){ pw3[i]=copy(64); pb3[i]=copy(64); }
  for(int i=0;i<3;i++){ for(int k=0;k<(i==2?3:2);k++) ud[i][k]=copy(192); up[i]=mat(64,64); ub[i]=copy(64); } ow=copy(192); ob=copy(1); fi=gl(8,64,32); f0=gru(256); f1=gru(256); fs=gl(16,32,16); fo=gl(16,16,60); k1=copy(1600); k2=mat(10,10); k2b=copy(10); start=copy(577);
  int n=TM*48*192*4; ta=alloc(n>3*256*4?n:0); tb=alloc(n); tc=alloc(480*64*4); bi=alloc(TM*48*128*4); by=alloc(TM*128*4); bx=alloc(TM*48*64*4);
  E0=alloc(TM*480*256); E1=alloc(TM*160*256); E2=alloc(TM*80*256); E3=alloc(TM*40*256); X3=alloc(TM*40*256); C0=alloc((TM+4)*96*256); C1=alloc(TM*48*256); A=alloc(TM*2560*4); B=alloc(TM*2560*4); Y0=alloc(TM*80*256); Y1=alloc(TM*160*256); Y2=alloc(TM*480*256); G9=alloc(480*9*4); em=alloc(TM*1024*4); emb=alloc(TM*512*4); }
static void gather(const f *x,int F){ for(int q=0;q<F;q++) for(int t=0;t<3;t++) for(int k=0;k<3;k++){ int p=q+k-1; G9[q*9+t*3+k]= p>=0&&p<F ? x[t*F+p] : 0; } }
static void gseq(Gru *g,const f *x,f *h,f *y,int T){ for(int t=0;t<T;t++) step(g,x+t*256,256,h,256,y+t*256,256,1); }
/* erb[T+2][480], re/im[T+2][96] -> mask[T][480], coef[T][96][10] */
static void net(const f *erb,const f *sr,const f *si,f *mask,f *coef,int T){
  for(int t=0;t<T;t++){ gather(erb+t*480,480); mul(G9,9,e0m,E0+t*480*64,64,480,0); relub(E0+t*480*64,e0b,480,64,64); }
  seprun(&es[0],E0,480,3,E1,160,T); seprun(&es[1],E1,160,2,E2,80,T); seprun(&es[2],E2,80,2,E3,40,T);
  f *c0=C0+4*96*64;
  for(int t=0;t<T;t++){ gather(sr+t*96,96); mul(G9,9,c0a,tc,64,96,0); gather(si+t*96,96); mul(G9,9,c0b,tc+32,64,96,0); mul(tc,64,c0p,c0+t*96*64,64,96,0); relub(c0+t*96*64,c0pb,96,64,64); }
  seprun(&c1s,c0,96,2,C1,48,T); memcpy(X3,E3,T*40*256);
  for(int i=0;i<2;i++) blockrun(&be[i],X3,st_e[i],T,40);
  for(int i=0;i<2;i++) blockrun(&bd[i],C1,st_d[i],T,48);
  glrun(&fe,X3,A,T,1); glrun(&fd,C1,B,T,1); for(int t=0;t<T;t++){ memcpy(em+t*1024,A+t*512,2048); memcpy(em+t*1024+512,B+t*512,2048); }
  glrun(&gi,em,A,T,1); gseq(&g0,A,st_g[0],B,T); glrun(&go,B,emb,T,1);
  glrun(&di,emb,A,T,1); gseq(&d0,A,st_g[1],B,T); gseq(&d1,B,st_g[2],A,T); glrun(&dz,A,B,T,1); glrun(&fx,B,A,T,1);
  const f *skip[4]={E3,E2,E1,E0}; f *cur=A,*nx[3]={Y0,Y1,Y2}; int F=40; const int mulf[3]={2,2,3};
  for(int l=0;l<4;l++){ const f *a=pw3[l],*b=pb3[l],*s=skip[l]; v z=S1(0); for(int i=0;i<T*F;i++) for(int c=0;c<64;c+=4) ST(cur+i*64+c,ADD(LD(cur+i*64+c),wasm_f32x4_pmax(z,MADD(LD(s+i*64+c),LD(a+c),LD(b+c)))));
    if(l==3) break; int k=mulf[l]; for(int t=0;t<T;t++){ for(int j=0;j<k;j++) dwc(ud[l][j],cur+t*F*64,F,1,tc+j*64,F,k*64); mul(tc,64,up[l],nx[l]+t*F*k*64,64,F*k,0); relub(nx[l]+t*F*k*64,ub[l],F*k,64,64); } cur=nx[l]; F*=k; }
  for(int t=0;t<T;t++) for(int q=0;q<480;q++){ v s=S1(0); const f *x=cur+(t*480+q)*64; for(int c=0;c<64;c+=4){ s=MADD(LD(ow+64+c),LD(x+c),s); if(q) s=MADD(LD(ow+c),LD(x-64+c),s); if(q<479) s=MADD(LD(ow+128+c),LD(x+64+c),s); } mask[t*480+q]=hsum(s)+ob[0]; }
  for(int i=0;i<T*480;i+=4) ST(mask+i,vsig(LD(mask+i)));
  glrun(&fi,emb,A,T,1); gseq(&f0,A,st_g[3],B,T); gseq(&f1,B,st_g[4],A,T); glrun(&fs,emb,B,T,0); for(int i=0;i<T*256;i+=4) ST(A+i,ADD(LD(A+i),LD(B+i)));
  glrun(&fo,A,coef,T,0); for(int i=0;i<T*960;i+=4) ST(coef+i,vtanh(LD(coef+i)));
  for(int t=0;t<T;t++){ for(int q=0;q<96;q++){ f z[16] __attribute__((aligned(16))); for(int o=0;o<10;o++){ v s=S1(0); int g=o/5*32; for(int d=0;d<5;d++){ const f *x=C0+((t+d)*96+q)*64+g,*k=k1+o*160; for(int c=0;c<32;c+=4){ v kk=wasm_f32x4_make(k[c*5+d],k[c*5+5+d],k[c*5+10+d],k[c*5+15+d]); s=MADD(kk,LD(x+c),s); } } z[o]=hsum(s); } f y[16]; mul(z,10,k2,y,10,1,0); for(int o=0;o<10;o++){ f r=y[o]+k2b[o]; if(r>0) coef[(t*96+q)*10+o]+=r; } } }
  for(int i=0;i<4*96*64;i++) C0[i]=C0[T*96*64+i]; }

/* ---------- Fourier transform of 960 samples: 480 complex numbers, 480 = 4*4*2*3*5 ---------- */
static f tw[960*2],win[960]; static int ready;
static void fftinit(void){ if(ready) return; ready=1; const double P=3.14159265358979323846; for(int i=0;i<960;i++){ tw[2*i]=dsin(P/2-2*P*i/960); tw[2*i+1]=-dsin(2*P*i/960); double s=dsin(P*(i+.5)/960); win[i]=dsin(P/2*s*s); } }
static void cfft(f *a,f *b,int inv){ static const int R[5]={4,4,2,3,5}; int n=480,s=1; f *x=a,*y=b;    /* Stockham */
  for(int l=0;l<5;l++){ int r=R[l],m=n/r; for(int p=0;p<m;p++) for(int q=0;q<s;q++){ f zr[5],zi[5]; for(int k=0;k<r;k++){ zr[k]=x[2*(q+s*(p+m*k))]; zi[k]=x[2*(q+s*(p+m*k))+1]; }
      for(int j=0;j<r;j++){ f sr=0,si=0; for(int k=0;k<r;k++){ int e=(k*j%r)*(960/r); f c=tw[2*e],d=inv?-tw[2*e+1]:tw[2*e+1]; sr+=zr[k]*c-zi[k]*d; si+=zr[k]*d+zi[k]*c; } int e=(p*j*(960/n))%960; f c=tw[2*e],d=inv?-tw[2*e+1]:tw[2*e+1]; f *o=y+2*(q+s*(r*p+j)); o[0]=sr*c-si*d; o[1]=sr*d+si*c; } }
    n=m; s*=r; f *t=x;x=y;y=t; }
  if(x!=a) for(int i=0;i<960;i++) a[i]=x[i]; }
static f wk[960],wj[960];
static void rfft(const f *x,f *X){ for(int i=0;i<960;i++) wk[i]=x[i]*win[i]; cfft(wk,wj,0); for(int k=0;k<=480;k++){ int a=k%480,b=(480-k)%480; f er=.5f*(wk[2*a]+wk[2*b]),ei=.5f*(wk[2*a+1]-wk[2*b+1]),or=.5f*(wk[2*a+1]+wk[2*b+1]),oi=-.5f*(wk[2*a]-wk[2*b]); f c=k<480?tw[2*k]:-1,d=k<480?tw[2*k+1]:0; X[2*k]=er+or*c-oi*d; X[2*k+1]=ei+or*d+oi*c; } }
static void irfft(const f *X,f *out){ for(int k=0;k<480;k++){ const f *a=X+2*k,*b=X+2*(480-k); f er=a[0]+b[0],ei=a[1]-b[1],pr=a[0]-b[0],pi=a[1]+b[1]; f c=tw[2*k],d=-tw[2*k+1]; f or=pr*c-pi*d,oi=pr*d+pi*c; wk[2*k]=er-oi; wk[2*k+1]=ei+or; } cfft(wk,wj,1); for(int i=0;i<960;i++) out[i]+=wk[i]*win[i]*(1.f/960); }

/* ---------- a weak recording has no high frequencies: guess them ----------
   A very small network (trained for this page) looks at the loudness of the bands that exist and guesses the loudness of the
   missing bands. Their fine detail comes from the band below, mixed with noise. */
#define NB 24                                          /* bands of 500 Hz, 10 bins each */
#define AHEAD 3
static Mat bin,bout; static const f *bib,*bob; static Gru bg; static int hasb;
__attribute__((export_name("init_bands"))) void init_bands(const f *weights){ w=weights; bin=mat(NB*2,64); bib=copy(64); bg=gru(64); bout=mat(64,NB); bob=copy(NB); hasb=1; }
static u seed=1; static f noise(void){ seed=seed*1664525u+1013904223u; return (f)(int)seed*4.65661e-10f; }
static void extend(f *D,f *S,int T,int cb){             /* D: 96 bins under 4.8 kHz, S: the rest. cb = first missing band */
  f h[64] __attribute__((aligned(16))),y[64] __attribute__((aligned(16))),z[64] __attribute__((aligned(16))),in[NB*2],o[NB+8]; memset(h,0,sizeof h); u m=mark(); f *E=alloc((T+AHEAD)*(NB+1)*4); memset(E,0,(T+AHEAD)*(NB+1)*4);
  for(int t=0;t<T;t++){ f *e=E+t*(NB+1),r=0; for(int b=0;b<cb;b++){ f p=0; for(int k=b*10;k<b*10+10;k++){ const f *q=k<96?D+t*192+2*k:S+t*962+2*k; p+=q[0]*q[0]+q[1]*q[1]; } e[b]=flog(p+1e-7f); r+=e[b]; } e[NB]=r/cb; }
  int L=cb>=12?8:cb>=10?6:4;                           /* copy from this many bands lower (an even number of bins, so the phase fits) */
  for(int t=0;t<T+AHEAD;t++){ int tt=t<T?t:T-1; f *e=E+tt*(NB+1); for(int b=0;b<NB;b++){ in[b]=b<cb?(e[b]-e[NB])*.25f:0; in[NB+b]=b<cb; } mul(in,NB*2,bin,z,64,1,0); relub(z,bib,1,64,64); step(&bg,z,64,h,64,y,64,1); if(t<AHEAD) continue; mul(y,64,bout,o,NB,1,0);
    int q=t-AHEAD; f *X=S+q*962,ref=E[q*(NB+1)+NB]; f last=0;
    for(int b=cb;b<30;b++){ f g=b<NB?ref+4*(o[b]+bob[b])-.3f:last-.5f; if(b==NB-1||b>=NB) last=g; if(g>ref+3) g=ref+3; int from=b-L; while(from>=cb) from-=L; f p=1e-9f; for(int k=from*10;k<from*10+10;k++){ const f *x=k<96?D+q*192+2*k:X+2*k; p+=x[0]*x[0]+x[1]*x[1]; }
      f G=fexp(.5f*g),c=G/__builtin_sqrtf(p),mixn=b<12?.35f:b<18?.55f:.75f,ca=c*__builtin_sqrtf(1-mixn*mixn),nn=G*mixn*.3873f;   /* 10 bins, 2 parts, uniform noise */
      for(int k=0;k<10;k++){ int d=b*10+k,sk=from*10+k; const f *x=sk<96?D+q*192+2*sk:X+2*sk; f re=x[0]*ca+noise()*nn,im=x[1]*ca+noise()*nn; f *y_=d<96?D+q*192+2*d:X+2*d; y_[0]=re; y_[1]=im; } } }
  release(m); }

/* ---------- sound -> clean sound, any length ---------- */
#define WN (1.f/960)
__attribute__((export_name("clean"))) void clean(f *x,int n,f *out,int cb){
  fftinit(); u m=mark(); int T=n/480+2; f *S=alloc((T+6)*962*4+64); memset(S,0,(T+6)*962*4); S+=2*962;          /* spectrum, two empty frames around */
  f *mu=alloc(481*4),*sq=alloc(96*4),*erb=alloc((TM+2)*480*4),*sr=alloc((TM+2)*96*4),*si=alloc((TM+2)*96*4),*mask=alloc((TM+0)*480*4),*coef=alloc(TM*960*4),*D=alloc((T+TM+4)*192*4),fr[960];
  for(int i=0;i<481;i++) mu[i]=start[i]; for(int i=0;i<96;i++) sq[i]=start[481+i]; memset(erb,0,960*4); memset(sr,0,192*4); memset(si,0,192*4); memset(C0,0,4*96*256); memset(st_e,0,sizeof st_e); memset(st_d,0,sizeof st_d); memset(st_g,0,sizeof st_g);
  /* the network looks 2 frames ahead: its answer number t belongs to frame t-2 */
  for(int t0=0;t0<T+2;t0+=TM){ int L=T+2-t0<TM?T+2-t0:TM;
    for(int j=0;j<L;j++){ int t=t0+j; f z[962],*X=t<T?S+t*962:z; int at=(t-1)*480; if(t<T){ for(int i=0;i<960;i++){ int p=at+i; if(p<0)p=-p; fr[i]=p<n?x[p]:0; } rfft(fr,X); } else memset(z,0,sizeof z);
      f *e=erb+(j+2)*480,*a=sr+(j+2)*96,*b=si+(j+2)*96;
      for(int i=0;i<481;i++){ f re=X[2*i]*WN,im=X[2*i+1]*WN,g=__builtin_sqrtf(re*re+im*im),d=4.34294482f*flog(g+1e-10f); mu[i]=.98f*mu[i]+.02f*d; if(i<480) e[i]=(d-mu[i])*.025f; if(i<96){ sq[i]=.98f*sq[i]+.02f*g; f q=1/__builtin_sqrtf(sq[i]+1e-12f); a[i]=re*q; b[i]=im*q; } } }
    net(erb,sr,si,mask,coef,L);
    for(int j=0;j<L;j++){ int t=t0+j-2; if(t<0||t>=T) continue; f *X=S+t*962,*M=mask+j*480; for(int i=0;i<480;i++){ X[2*i]*=M[i]; X[2*i+1]*=M[i]; } X[960]*=M[478]; X[961]*=M[478]; }
    /* deep filter under 4.8 kHz: a weighted sum of 5 neighbouring frames. It needs masked frames up to t+2, so keep the weights */
    static f keep[(TM+4)*960]; static int kn; if(!t0) kn=0; for(int j=0;j<L;j++){ int t=t0+j-2; if(t<0||t>=T) continue; memcpy(keep+kn*960,coef+j*960,3840); kn++; }
    int have=t0+L-2, first=have-kn, done=0; for(int k=0;k<kn;k++){ int t=first+k; if(t+2>=have && t0+L<T+2) break; f *o=D+t*192; for(int q=0;q<96;q++){ f r=0,i_=0; const f *c=keep+k*960+q*10; for(int d=0;d<5;d++){ const f *X=S+(t-2+d)*962+2*q; if(t-2+d>=T) continue; r+=X[0]*c[2*d]-X[1]*c[2*d+1]; i_+=X[0]*c[2*d+1]+X[1]*c[2*d]; } o[2*q]=r; o[2*q+1]=i_; } done++; }
    for(int i=0;i<(kn-done)*960;i++) keep[i]=keep[done*960+i]; kn-=done;
    for(int i=0;i<960;i++) erb[i]=erb[L*480+i]; for(int i=0;i<192;i++){ sr[i]=sr[L*96+i]; si[i]=si[L*96+i]; }
    }
  if(hasb&&cb>0&&cb<22) extend(D,S,T,cb);
  memset(out,0,n*4);
  for(int t=0;t<T;t++){ f *X=S+t*962; memcpy(X,D+t*192,768); X[1]=0; X[961]=0; memset(fr,0,3840); irfft(X,fr); int at=(t-1)*480; for(int i=0;i<960;i++){ int p=at+i; if(p>=0&&p<n) out[p]+=fr[i]; } }
  release(m); }

/* ---------- loud and clear: the same four stages as loudness.js, for long sounds ---------- */
static f fdb(double p){ return 4.34294482f*flog((f)p+1e-18f); }
static f level(const f *a,int n){ int N=2400,c=n/N; if(c<1) return -90; u m=mark(); f *p=alloc(c*4); double s=0; for(int i=0;i<c;i++){ f q=0; for(int j=i*N;j<i*N+N;j++) q+=a[j]*a[j]; p[i]=q/N; s+=p[i]; } f gate=s/c/10; s=0; int k=0; for(int i=0;i<c;i++) if(p[i]>=gate){ s+=p[i]; k++; } release(m); return fdb(s/(k?k:1)); }
static void biquad(f *a,int n,double b0,double b1,double b2,double a0,double a1,double a2){ b0/=a0;b1/=a0;b2/=a0;a1/=a0;a2/=a0; double x1=0,x2=0,y1=0,y2=0; for(int i=0;i<n;i++){ double x=a[i],y=b0*x+b1*x1+b2*x2-a1*y1-a2*y2; x2=x1;x1=x;y2=y1;y1=y; a[i]=y; } }
static void peak(f *a,int n,double fr,double q,f gain){ if(gain>-.1f&&gain<.1f) return; double W=2*3.14159265358979323846*fr/48000,s=dsin(W)/(2*q),c=dsin(W+1.57079632679489662),A=fexp(gain*.0575646273f); biquad(a,n,1+s*A,-2*c,1-s*A,1+s/A,-2*c,1-s/A); }
static f damp(f d){ return fexp(d*.115129255f); }
__attribute__((export_name("strong"))) void strong(f *a,int n,f *out,f low,f mid,f high,f target){
  double W=2*3.14159265358979323846*90/48000,s=dsin(W)/1.42,c=dsin(W+1.57079632679489662); biquad(a,n,(1+c)/2,-1-c,(1+c)/2,1+s,-2*c,1-s); peak(a,n,280,.9,low); peak(a,n,3000,.8,mid); peak(a,n,8000,.7,high);
  f middle=level(a,n),up=fexp(-1/(.004f*48000)),down=fexp(-1/(.12f*48000)),sm=fexp(-16/(.008f*48000)),e=0,g=0,now=1;
  for(int i=0;i<n;i+=16){ int end=i+16<n?i+16:n; for(int j=i;j<end;j++){ f p=a[j]*a[j]; e=p+(e-p)*(p>e?up:down); } f d=fdb(e)-middle,want=d>-12?-(d+12)*.4f:d<-30?((d+30)*.8f<-14?-14:(d+30)*.8f):0; g=want+(g-want)*sm; f nx=damp(g),st=(nx-now)/16; for(int j=i;j<end;j++){ now+=st; a[j]*=now; } }
  f gain=target-level(a,n); if(gain>50) gain=50;
  static f last[192],what[256]; static int where[256];
  for(int it=0;it<4;it++){ f G=damp(gain),hold=1,back=1-fexp(-1/(.06f*48000)); double sum=192; int hd=0,tl=0; for(int i=0;i<192;i++) last[i]=1;
    for(int i=0;i<n+192;i++){ f x=i<n?__builtin_fabsf(a[i])*G:0,need=x>.94f?.94f/x:1; while(tl>hd&&what[(tl-1)&255]>=need) tl--; where[tl&255]=i; what[tl&255]=need; tl++; if(where[hd&255]<=i-192) hd++; f h=hold+(1-hold)*back,m=what[hd&255]; hold=m<h?m:h; int k=i%192; sum+=hold-last[k]; last[k]=hold; int o=i-191; if(o>=0&&o<n){ f y=a[o]*G*(f)(sum/192); out[o]=y>.94f?.94f:y<-.94f?-.94f:y; } }
    f miss=target-level(out,n); if((miss<.3f&&miss>-.3f)||gain>=50) break; gain+=miss; if(gain>50) gain=50; } }
