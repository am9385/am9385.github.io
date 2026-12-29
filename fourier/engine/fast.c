/* fast.c: the light voice model, for long recordings.
   sound (32,000 samples a second) -> Fourier transform of 32 ms windows -> GTCRN decides how much of each frequency
   is voice -> inverse transform -> sound. The network is GTCRN by Xiaobin Rong (MIT License), 48 thousand numbers.
   Everything is stored as [channel][frequency][time], so that one instruction works on 4 moments together. */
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
#define SP wasm_v128_load32_splat
#define ADD wasm_f32x4_add
#define SUB wasm_f32x4_sub
#define MUL wasm_f32x4_mul
#define EXPORT(n) __attribute__((export_name(#n)))
extern unsigned char __heap_base; static u top;
EXPORT(alloc) void *alloc(u n){ if(!top) top=((u)&__heap_base+63)&~63u; u p=top; top=(top+n+63)&~63u; u have=__builtin_wasm_memory_size(0)*65536u; if(top>have) if(__builtin_wasm_memory_grow(0,(top-have+65535)/65536)==(unsigned long)-1) __builtin_trap(); return (void*)p; }
EXPORT(mark) u mark(void){ return top; }
EXPORT(release) void release(u m){ top=m; }
void *memset(void *d,int c,unsigned long n){ unsigned char *p=d; while(n--) *p++=c; return d; }
void *memcpy(void *d,const void *s,unsigned long n){ unsigned char *p=d; const unsigned char *q=s; while(n>=16){ ST(p,LD(q)); p+=16;q+=16;n-=16; } while(n--) *p++=*q++; return d; }
static inline v vexp(v x){ x=wasm_f32x4_pmin(wasm_f32x4_pmax(x,S1(-87.f)),S1(87.f)); v n=wasm_f32x4_nearest(MUL(x,S1(1.44269504f))); v r=SUB(SUB(x,MUL(n,S1(.693359375f))),MUL(n,S1(-2.12194440e-4f)));
  v p=S1(8.3334519073e-3f); p=MADD(p,r,S1(4.1665795894e-2f)); p=MADD(p,r,S1(1.6666665459e-1f)); p=MADD(p,r,S1(.5f)); p=MADD(MUL(p,r),r,ADD(r,S1(1.f)));
  return MUL(p,wasm_i32x4_shl(wasm_i32x4_add(wasm_i32x4_trunc_sat_f32x4(n),wasm_i32x4_splat(127)),23)); }
static inline v vsig(v x){ v one=S1(1.f); return wasm_f32x4_div(one,ADD(one,vexp(wasm_f32x4_neg(x)))); }
static inline v vtanh(v x){ v one=S1(1.f); return SUB(one,wasm_f32x4_div(S1(2.f),ADD(one,vexp(ADD(x,x))))); }
static double dsin(double x){ const double P=3.14159265358979323846; x-=2*P*__builtin_floor(x/(2*P)+.5); if(x>P/2)x=P-x; if(x<-P/2)x=-P-x; double z=x*x,t=x,s=x; for(int i=1;i<12;i++){ t*=-z/((2*i)*(2*i+1)); s+=t; } return s; }
static inline f hsum(v s){ return wasm_f32x4_extract_lane(s,0)+wasm_f32x4_extract_lane(s,1)+wasm_f32x4_extract_lane(s,2)+wasm_f32x4_extract_lane(s,3); }

#define T 32                                            /* moments in one go: 0.5 s */
#define ROW(p,i) ((p)+(i)*T)
/* out = bias + sum of w[k]*in[k], n numbers (n = a multiple of 4) */
typedef struct { const f *p[64]; const f *w[64]; int n; } List;
static inline void add(List *l,const f *p,const f *w){ if(p){ l->p[l->n]=p; l->w[l->n++]=w; } }
static void comb(const List *l,f bias,f *out,int n){ int K=l->n,i=0; v B=S1(bias);
  for(;i+16<=n;i+=16){ v a=B,b=B,c=B,d=B; for(int k=0;k<K;k++){ v w=SP(l->w[k]); const f *q=l->p[k]+i; a=MADD(w,LD(q),a); b=MADD(w,LD(q+4),b); c=MADD(w,LD(q+8),c); d=MADD(w,LD(q+12),d); } ST(out+i,a); ST(out+i+4,b); ST(out+i+8,c); ST(out+i+12,d); }
  for(;i<n;i+=4){ v a=B; for(int k=0;k<K;k++) a=MADD(SP(l->w[k]),LD(l->p[k]+i),a); ST(out+i,a); } }
static void prelu(f *x,f a){ v A=S1(a),z=S1(0); for(int i=0;i<T;i+=4){ v q=LD(x+i); ST(x+i,wasm_v128_bitselect(q,MUL(q,A),wasm_f32x4_ge(q,z))); } }

static const f *w; static const f *take(int n){ const f *q=w; w+=n; return q; }
typedef struct { int i,h; const f *W,*R,*bw,*br; } Gru;
static Gru gru(int i,int h){ Gru g={i,h}; g.W=take(3*h*i); g.R=take(3*h*h); g.bw=take(3*h); g.br=take(3*h); return g; }
/* one step for n sequences together: x[i] = rows of n numbers, h[k*ld] = state */
static void step(const Gru *g,const f *const *x,f *h,int ld,int n){ int H=g->h; static f r[8][36],z[8][36],c[8][36],b[36]; List l;
  for(int o=0;o<H;o++) for(int q=0;q<2;q++){ l.n=0; int m=q*H+o; for(int i=0;i<g->i;i++) add(&l,x[i],g->W+m*g->i+i); for(int i=0;i<H;i++) add(&l,h+i*ld,g->R+m*H+i); f *d=q?z[o]:r[o]; comb(&l,g->bw[m]+g->br[m],d,n); for(int i=0;i<n;i+=4) ST(d+i,vsig(LD(d+i))); }
  for(int o=0;o<H;o++){ int m=2*H+o; l.n=0; for(int i=0;i<g->i;i++) add(&l,x[i],g->W+m*g->i+i); comb(&l,g->bw[m],c[o],n); l.n=0; for(int i=0;i<H;i++) add(&l,h+i*ld,g->R+m*H+i); comb(&l,g->br[m],b,n); for(int i=0;i<n;i+=4) ST(c[o]+i,vtanh(MADD(LD(r[o]+i),LD(b+i),LD(c[o]+i)))); }
  for(int o=0;o<H;o++) for(int i=0;i<n;i+=4){ v Z=LD(z[o]+i),C=LD(c[o]+i); ST(h+o*ld+i,MADD(Z,SUB(LD(h+o*ld+i),C),C)); } }

/* ---------- the layers ---------- */
typedef struct { const f *w,*b,*a; } Conv;
static Conv cv(int n,int o,int act){ Conv c; c.w=take(n); c.b=take(o); c.a=act?take(1):0; return c; }
typedef struct { Conv p1,d,p2; Gru g; f WT[24][48],bias[48]; const f *fw,*fb; int dil; f past[16][33][10+2]; f h[16]; } Gt;
static void gtinit(Gt *g,int dil){ g->dil=dil; g->p1=cv(16*24,16,1); g->d=cv(16*9,16,1); g->p2=cv(8*16,8,0); g->g=gru(8,16); g->fw=take(8*16); g->fb=take(8); for(int i=0;i<24;i++) for(int o=0;o<48;o++) g->WT[i][o]=i<8?g->g.W[o*8+i]:g->g.R[o*16+i-8]; for(int o=0;o<48;o++) g->bias[o]=g->g.bw[o]+g->g.br[o]; }
static f A1[16*33][T] __attribute__((aligned(16))),A2[16][33][10+T] __attribute__((aligned(16))),A3[8*33][T] __attribute__((aligned(16)));
static void gt(Gt *g,const f *x,f *y,int len){              /* x,y: 16 channels, 33 bands. The first 8 are worked on, the last 8 pass; then they are shuffled */
  List l; int P=2*g->dil;
  for(int o=0;o<16;o++) for(int q=0;q<33;q++){ l.n=0; for(int c=0;c<8;c++) for(int k=0;k<3;k++){ int p=q+k-1; if(p>=0&&p<33) add(&l,ROW(x,c*33+p),g->p1.w+o*24+c*3+k); } f *d=A2[o][q]+P; memcpy(A2[o][q],g->past[o][q],P*4); comb(&l,g->p1.b[o],d,T); prelu(d,*g->p1.a); for(int i=0;i<P;i++) g->past[o][q][i]=A2[o][q][len+i]; }
  for(int o=0;o<16;o++) for(int q=0;q<33;q++){ l.n=0; for(int k=0;k<3;k++) for(int j=0;j<3;j++){ int p=q+1-j; if(p>=0&&p<33) add(&l,A2[o][p]+P-k*g->dil,g->d.w+o*9+k*3+j); } comb(&l,g->d.b[o],A1[o*33+q],T); prelu(A1[o*33+q],*g->d.a); }
  for(int o=0;o<8;o++) for(int q=0;q<33;q++){ l.n=0; for(int c=0;c<16;c++) add(&l,A1[c*33+q],g->p2.w+o*16+c); comb(&l,g->p2.b[o],A3[o*33+q],T); }
  static f z[8][T] __attribute__((aligned(16))),at[8][T] __attribute__((aligned(16)));
  for(int o=0;o<8;o++) for(int i=0;i<T;i+=4){ v s=S1(0); for(int q=0;q<33;q++){ v a=LD(A3[o*33+q]+i); s=MADD(a,a,s); } ST(z[o]+i,MUL(s,S1(1.f/33))); }
  for(int t=0;t<len;t++){ f s[48] __attribute__((aligned(16))),c[16] __attribute__((aligned(16)));                    /* attention: how important is each channel now? */
    for(int o=0;o<32;o+=4){ v a=LD(g->bias+o); for(int i=0;i<8;i++) a=MADD(S1(z[i][t]),LD(g->WT[i]+o),a); for(int i=0;i<16;i++) a=MADD(SP(g->h+i),LD(g->WT[8+i]+o),a); ST(s+o,vsig(a)); }
    for(int o=0;o<16;o+=4){ v a=LD(g->g.bw+32+o),b=LD(g->g.br+32+o); for(int i=0;i<8;i++) a=MADD(S1(z[i][t]),LD(g->WT[i]+32+o),a); for(int i=0;i<16;i++) b=MADD(SP(g->h+i),LD(g->WT[8+i]+32+o),b); ST(c+o,vtanh(MADD(LD(s+o),b,a))); }
    for(int o=0;o<16;o+=4){ v Z=LD(s+16+o),C=LD(c+o); ST(g->h+o,MADD(Z,SUB(LD(g->h+o),C),C)); }
    for(int o=0;o<8;o++){ v a=S1(0); for(int i=0;i<16;i+=4) a=MADD(LD(g->fw+o*16+i),LD(g->h+i),a); at[o][t]=hsum(a)+g->fb[o]; } }
  for(int o=0;o<8;o++){ for(int i=0;i<T;i+=4) ST(at[o]+i,vsig(LD(at[o]+i))); for(int q=0;q<33;q++){ const f *a=A3[o*33+q],*b=ROW(x,(8+o)*33+q); f *d=ROW(y,2*o*33+q),*e=ROW(y,(2*o+1)*33+q); for(int i=0;i<T;i+=4){ ST(d+i,MUL(LD(a+i),LD(at[o]+i))); ST(e+i,LD(b+i)); } } } }

typedef struct { Gru a[2][2]; Conv fc; const f *lw,*lb; Gru t[2]; Conv fc2; const f *lw2,*lb2; f h[2][8][36]; } Dp;
static void dpinit(Dp *d){ for(int i=0;i<2;i++) for(int k=0;k<2;k++) d->a[i][k]=gru(8,4); d->fc=cv(256,16,0); d->lw=take(16*33); d->lb=take(16*33); for(int i=0;i<2;i++) d->t[i]=gru(8,8); d->fc2=cv(256,16,0); d->lw2=take(16*33); d->lb2=take(16*33); }
static f B1[16*33][T] __attribute__((aligned(16))),B2[16*33][T] __attribute__((aligned(16))),C1[T][16][36] __attribute__((aligned(16)));
/* x += norm(M*b): the mean and the size of all 528 numbers of one moment */
static void addnorm(f *x,const Conv *m,const f *lw,const f *lb){ List l; static f mean[T] __attribute__((aligned(16))),var[T] __attribute__((aligned(16)));
  for(int o=0;o<16;o++) for(int q=0;q<33;q++){ l.n=0; for(int c=0;c<16;c++) add(&l,B1[c*33+q],m->w+o*16+c); comb(&l,m->b[o],B2[o*33+q],T); }
  for(int i=0;i<T;i+=4){ v s=S1(0); for(int k=0;k<528;k++) s=ADD(s,LD(B2[k]+i)); v M=MUL(s,S1(1.f/528)); s=S1(0); for(int k=0;k<528;k++){ v a=SUB(LD(B2[k]+i),M); s=MADD(a,a,s); } ST(mean+i,M); ST(var+i,wasm_f32x4_div(S1(1.f),wasm_f32x4_sqrt(ADD(MUL(s,S1(1.f/528)),S1(1e-8f))))); }
  for(int k=0;k<528;k++){ v W=S1(lw[k]),B=S1(lb[k]); f *d=ROW(x,k); for(int i=0;i<T;i+=4) ST(d+i,ADD(LD(d+i),MADD(MUL(SUB(LD(B2[k]+i),LD(mean+i)),LD(var+i)),W,B))); } }
static void dp(Dp *d,f *x,int len){ const f *in[8];
  for(int r=0;r<2;r++) for(int k=0;k<2;k++){ static f h[4][T] __attribute__((aligned(16))); memset(h,0,sizeof h); for(int s=0;s<33;s++){ int q=k?32-s:s; for(int c=0;c<8;c++) in[c]=ROW(x,(r*8+c)*33+q); step(&d->a[r][k],in,h[0],T,T); for(int c=0;c<4;c++) memcpy(B1[(r*8+k*4+c)*33+q],h[c],T*4); } }
  addnorm(x,&d->fc,d->lw,d->lb);
  for(int c=0;c<16;c++) for(int q=0;q<33;q++){ const f *p=ROW(x,c*33+q); for(int t=0;t<len;t++) C1[t][c][q]=p[t]; }
  for(int t=0;t<len;t++) for(int r=0;r<2;r++){ for(int c=0;c<8;c++) in[c]=C1[t][r*8+c]; step(&d->t[r],in,d->h[r][0],36,36); for(int c=0;c<8;c++) for(int q=0;q<33;q++) B1[(r*8+c)*33+q][t]=d->h[r][c][q]; }
  addnorm(x,&d->fc2,d->lw2,d->lb2); }

/* ---------- the network ---------- */
static const f *erb,*ierb; static Conv e0,e1,d3,d4; static Gt en[3],de[3]; static Dp dpr[2]; static int e_lo[64],e_hi[64],i_lo[192],i_hi[192];
EXPORT(init) void init(const f *weights){ w=weights; erb=take(64*192); ierb=take(192*64);
  for(int b=0;b<64;b++){ e_lo[b]=192; e_hi[b]=0; for(int k=0;k<192;k++) if(erb[b*192+k]!=0){ if(k<e_lo[b]) e_lo[b]=k; e_hi[b]=k+1; } } for(int k=0;k<192;k++){ i_lo[k]=64; i_hi[k]=0; for(int b=0;b<64;b++) if(ierb[k*64+b]!=0){ if(b<i_lo[k]) i_lo[k]=b; i_hi[k]=b+1; } }
  e0=cv(16*9*5,16,1); e1=cv(16*8*5,16,1); gtinit(&en[0],1); gtinit(&en[1],2); gtinit(&en[2],5); dpinit(&dpr[0]); dpinit(&dpr[1]); gtinit(&de[0],5); gtinit(&de[1],2); gtinit(&de[2],1); d3=cv(16*8*5,16,1); d4=cv(2*16*5,2,0); }
static void forget(void){ for(int i=0;i<3;i++){ memset(en[i].past,0,sizeof en[i].past); memset(en[i].h,0,64); memset(de[i].past,0,sizeof de[i].past); memset(de[i].h,0,64); } for(int i=0;i<2;i++) memset(dpr[i].h,0,sizeof dpr[i].h); }
static f F0[3*129][T] __attribute__((aligned(16))),X0[16*65][T] __attribute__((aligned(16))),X1[16*33][T] __attribute__((aligned(16))),E2[3][16*33][T] __attribute__((aligned(16))),Y[16*33][T] __attribute__((aligned(16))),Y1[16*65][T] __attribute__((aligned(16))),MK[2*129][T] __attribute__((aligned(16)));
static void sum(f *a,const f *b,int n){ for(int i=0;i<n*T;i+=4) ST(a+i,ADD(LD(a+i),LD(b+i))); }
/* spec[3][257][T] = size, real part, imaginary part -> mask[2][257][T] */
static void net(const f *spec,f *mask,int len){ List l;
  for(int c=0;c<3;c++){ for(int q=0;q<65;q++) memcpy(F0[c*129+q],ROW(spec,c*257+q),T*4); for(int b=0;b<64;b++){ l.n=0; for(int k=e_lo[b];k<e_hi[b];k++) add(&l,ROW(spec,c*257+65+k),erb+b*192+k); comb(&l,0,F0[c*129+65+b],T); } }
  for(int o=0;o<16;o++) for(int q=0;q<65;q++){ l.n=0; for(int c=0;c<3;c++) for(int s=0;s<3;s++) for(int k=0;k<5;k++){ int p=2*q+k-2,r=p+s-1; if(p>=0&&p<129&&r>=0&&r<129) add(&l,F0[c*129+r],e0.w+(o*9+c*3+s)*5+k); } comb(&l,e0.b[o],X0[o*65+q],T); prelu(X0[o*65+q],*e0.a); }
  for(int o=0;o<16;o++) for(int q=0;q<33;q++){ l.n=0; int g=o/8*8; for(int c=0;c<8;c++) for(int k=0;k<5;k++){ int p=2*q+k-2; if(p>=0&&p<65) add(&l,X0[(g+c)*65+p],e1.w+(o*8+c)*5+k); } comb(&l,e1.b[o],X1[o*33+q],T); prelu(X1[o*33+q],*e1.a); }
  gt(&en[0],X1[0],E2[0][0],len); gt(&en[1],E2[0][0],E2[1][0],len); gt(&en[2],E2[1][0],E2[2][0],len);
  memcpy(Y,E2[2],sizeof Y); dp(&dpr[0],Y[0],len); dp(&dpr[1],Y[0],len);
  for(int i=0;i<3;i++){ static f Z[16*33][T] __attribute__((aligned(16))); sum(Y[0],E2[2-i][0],16*33); gt(&de[i],Y[0],Z[0],len); memcpy(Y,Z,sizeof Y); }
  sum(Y[0],X1[0],16*33);
  for(int o=0;o<16;o++) for(int q=0;q<65;q++){ l.n=0; int g=o/8*8; for(int c=0;c<8;c++) for(int k=0;k<5;k++){ int p=q+2-k; if(!(p&1)&&p>=0&&p/2<33) add(&l,Y[(g+c)*33+p/2],d3.w+(o*8+c)*5+k); } comb(&l,d3.b[o],Y1[o*65+q],T); prelu(Y1[o*65+q],*d3.a); }
  sum(Y1[0],X0[0],16*65);
  for(int o=0;o<2;o++){ for(int q=0;q<129;q++){ l.n=0; for(int c=0;c<16;c++) for(int k=0;k<5;k++){ int p=q+2-k; if(!(p&1)&&p>=0&&p/2<65) add(&l,Y1[c*65+p/2],d4.w+(o*16+c)*5+k); } comb(&l,d4.b[o],MK[o*129+q],T); for(int i=0;i<T;i+=4) ST(MK[o*129+q]+i,vtanh(LD(MK[o*129+q]+i))); }
    for(int q=0;q<65;q++) memcpy(ROW(mask,o*257+q),MK[o*129+q],T*4); for(int k=0;k<192;k++){ l.n=0; for(int b=i_lo[k];b<i_hi[k];b++) add(&l,MK[o*129+65+b],ierb+k*64+b); comb(&l,0,ROW(mask,o*257+65+k),T); } } }

/* ---------- Fourier transform of 1024 samples ---------- */
#define N 1024
#define HOP 512
#define HALF 513
static f tw[N],win[N]; static int ready;
static void fftinit(void){ if(ready) return; ready=1; const double P=3.14159265358979323846; for(int i=0;i<HOP;i++){ tw[2*i]=dsin(P/2-2*P*i/N); tw[2*i+1]=-dsin(2*P*i/N); } for(int i=0;i<N;i++) win[i]=dsin(P*i/N); }   /* the root of a Hann window */
static void cfft(f *a,f *b,int inv){ int n=HOP,s=1; f *x=a,*y=b; const f sg=inv?-1:1;                                /* Stockham, 4*4*4*4*2 */
  for(;n>=4;n/=4,s*=4){ int m=n/4,st=2*(HOP/n); for(int p=0;p<m;p++){ int e=p*st; f c1=tw[2*e],d1=sg*tw[2*e+1]; f c2=c1*c1-d1*d1,d2=2*c1*d1,c3=c1*c2-d1*d2,d3=c1*d2+d1*c2;
      f *x0=x+2*s*p,*x1=x0+2*s*m,*x2=x1+2*s*m,*x3=x2+2*s*m,*o=y+8*s*p; for(int q=0;q<s;q++){ int k=2*q; f ar=x0[k]+x2[k],ai=x0[k+1]+x2[k+1],br=x0[k]-x2[k],bi=x0[k+1]-x2[k+1],cr=x1[k]+x3[k],ci=x1[k+1]+x3[k+1],er=sg*(x1[k+1]-x3[k+1]),ei=-sg*(x1[k]-x3[k]);
        o[k]=ar+cr; o[k+1]=ai+ci; f r=br+er,i=bi+ei; o[2*s+k]=r*c1-i*d1; o[2*s+k+1]=r*d1+i*c1; r=ar-cr;i=ai-ci; o[4*s+k]=r*c2-i*d2; o[4*s+k+1]=r*d2+i*c2; r=br-er;i=bi-ei; o[6*s+k]=r*c3-i*d3; o[6*s+k+1]=r*d3+i*c3; } } f *t=x;x=y;y=t; }
  if(n==2){ for(int q=0;q<s;q++){ int k=2*q; f ar=x[k],ai=x[k+1],br=x[2*s+k],bi=x[2*s+k+1]; y[k]=ar+br;y[k+1]=ai+bi;y[2*s+k]=ar-br;y[2*s+k+1]=ai-bi; } f *t=x;x=y;y=t; }
  if(x!=a) memcpy(a,x,N*4); }
static f wk[N] __attribute__((aligned(16))),wj[N] __attribute__((aligned(16)));
static void rfft(f *X){ cfft(wk,wj,0); for(int k=0;k<=HOP;k++){ int a=k%HOP,b=(HOP-k)%HOP; f er=.5f*(wk[2*a]+wk[2*b]),ei=.5f*(wk[2*a+1]-wk[2*b+1]),or=.5f*(wk[2*a+1]+wk[2*b+1]),oi=-.5f*(wk[2*a]-wk[2*b]); f c=k<HOP?tw[2*k]:-1,d=k<HOP?tw[2*k+1]:0; X[2*k]=er+or*c-oi*d; X[2*k+1]=ei+or*d+oi*c; } }
static void irfft(const f *X){ for(int k=0;k<HOP;k++){ const f *a=X+2*k,*b=X+2*(HOP-k); f er=a[0]+b[0],ei=a[1]-b[1],pr=a[0]-b[0],pi=a[1]+b[1]; f c=tw[2*k],d=-tw[2*k+1]; f or=pr*c-pi*d,oi=pr*d+pi*c; wk[2*k]=er-oi; wk[2*k+1]=ei+or; } cfft(wk,wj,1); }

/* ---------- any rate -> 32,000 samples a second ---------- */
static double bess(double x){ double s=1,t=1; for(int i=1;i<30;i++){ t*=(x/(2*i))*(x/(2*i)); s+=t; } return s; }
static f bank[1280*48] __attribute__((aligned(16))); static int bL,bM,bK;
/* L/M = new rate/old rate. Output i is the input at (first + (phase+i*M)/L) */
EXPORT(resample) void resample(const f *x,int n,int L,int M,int first,int phase,f *out,int m){
  if(L==1&&M==1){ for(int i=0;i<m;i++){ int p=first+i; out[i]=p>=0&&p<n?x[p]:0; } return; }
  if(bL!=L||bM!=M){ const double P=3.14159265358979323846; double cut=L<M?.94*L/M:.94; int K=(int)(24/(L<M?(double)L/M:1)); K=(K+7)&~7; if(L*K>1280*48) __builtin_trap(); bL=L;bM=M;bK=K; for(int p=0;p<L;p++){ double s=0; for(int k=0;k<K;k++){ double t=k-K/2+1-(double)p/L,r=2*t/K,w=r*r<1?bess(8*__builtin_sqrt(1-r*r))/bess(8):0,q=t*cut,h=q*q<1e-14?1:dsin(P*q)/(P*q); bank[p*K+k]=h*w; s+=h*w; } for(int k=0;k<K;k++) bank[p*K+k]/=s; } }
  int K=bK,at=first,ph=phase; for(int i=0;i<m;i++){ int s=at-K/2+1; const f *h=bank+ph*K; if(s>=0&&s+K<=n){ v a=S1(0),b=a; for(int k=0;k<K;k+=8){ a=MADD(LD(x+s+k),LD(h+k),a); b=MADD(LD(x+s+k+4),LD(h+k+4),b); } out[i]=hsum(ADD(a,b)); } else { f a=0; for(int k=0;k<K;k++) if(s+k>=0&&s+k<n) a+=x[s+k]*h[k]; out[i]=a; } ph+=M; at+=ph/L; ph%=L; } }

/* ---------- filters ---------- */
#define RATE 32000
static void biquad(f *a,int n,double b0,double b1,double b2,double a0,double a1,double a2){ b0/=a0;b1/=a0;b2/=a0;a1/=a0;a2/=a0; double x1=0,x2=0,y1=0,y2=0; for(int i=0;i<n;i++){ double x=a[i],y=b0*x+b1*x1+b2*x2-a1*y1-a2*y2; x2=x1;x1=x;y2=y1;y1=y; a[i]=y; } }
static f fexp(f x){ return wasm_f32x4_extract_lane(vexp(S1(x)),0); }
static f flog(f x){ union{f a;int i;}q={x}; int e=(q.i>>23)-127; q.i=(q.i&0x7fffff)|0x3f800000; f m=q.a; if(m>1.41421356f){m*=.5f;e++;} f y=(m-1)/(m+1),z=y*y; return 2*y*(1+z*(.333333333f+z*(.2f+z*(.142857143f+z*.111111111f))))+e*.693147181f; }
#define PI2 6.28318530717958647692
EXPORT(notch) void notch(f *a,int n,double fr){ double W=PI2*fr/RATE,s=dsin(12*PI2/2/RATE),c=dsin(W+1.57079632679489662); biquad(a,n,1,-2*c,1,1+s,-2*c,1-s); }   /* a hole 12 Hz wide */
static void peak(f *a,int n,double fr,double q,f gain){ if(gain>-.1f&&gain<.1f) return; double W=PI2*fr/RATE,s=dsin(W)/(2*q),c=dsin(W+1.57079632679489662),A=fexp(gain*.0575646273f); biquad(a,n,1+s*A,-2*c,1-s*A,1+s/A,-2*c,1-s/A); }

/* ---------- sound -> clean sound. power[2][513] collects the spectrum before and after ---------- */
EXPORT(clean) void clean(const f *x,int n,f *out,f gain,double *power){
  fftinit(); forget(); u m=mark(); int F=n/HOP+1; static f S[T][2*HALF],I[3*257][T] __attribute__((aligned(16))),M[2*257][T] __attribute__((aligned(16))); memset(out,0,n*4); f hi=1;
  for(int t0=0;t0<F;t0+=T){ int L=F-t0<T?F-t0:T; for(int j=0;j<T;j++){ if(j>=L){ for(int q=0;q<257;q++) I[q][j]=1e-6f,I[257+q][j]=I[514+q][j]=0; continue; } int at=(t0+j-1)*HOP; for(int i=0;i<N;i++){ int p=at+i; wk[i]=p>=0&&p<n?x[p]*win[i]*gain:0; } rfft(S[j]); const f *X=S[j]; for(int q=0;q<257;q++){ f r=X[2*q]*.5f,s=X[2*q+1]*.5f; I[257+q][j]=r; I[514+q][j]=s; I[q][j]=__builtin_sqrtf(r*r+s*s+1e-12f); } }
    net(I[0],M[0],L);
    for(int j=0;j<L;j++){ f *X=S[j]; f a=1e-9f,b=1e-9f; for(int q=0;q<HALF;q++) power[q]+=X[2*q]*X[2*q]+X[2*q+1]*X[2*q+1];
      for(int q=0;q<257;q++){ f r=X[2*q],s=X[2*q+1],c=M[q][j],d=M[257+q][j]; f e=r*r+s*s; X[2*q]=r*c-s*d; X[2*q+1]=s*c+r*d; if(q>=150&&q<250){ a+=e; b+=e*(c*c+d*d); } }
      f g=__builtin_sqrtf(b/a); hi=g; for(int q=257;q<HALF;q++){ X[2*q]*=hi; X[2*q+1]*=hi; }      /* over 8 kHz the network hears nothing: use its answer for 5 to 8 kHz */
      for(int q=0;q<HALF;q++) power[HALF+q]+=X[2*q]*X[2*q]+X[2*q+1]*X[2*q+1]; X[1]=0; X[2*HOP+1]=0; irfft(X); int at=(t0+j-1)*HOP; f k=1.f/N/gain; for(int i=0;i<N;i++){ int p=at+i; if(p>=0&&p<n) out[p]+=wk[i]*win[i]*k; } } }
  release(m); }

/* ---------- one loudness for the whole lecture ---------- */
#define BL 3200                                         /* 0.1 s */
EXPORT(blocks) int blocks(const f *a,int n,f *p){ int c=n/BL; for(int b=0;b<c;b++){ f s=0; for(int i=b*BL;i<b*BL+BL;i++) s+=a[i]*a[i]; p[b]=s/BL; } return c; }
static f fdb(double p){ return 4.34294482f*flog((f)p+1e-18f); }
static f damp(f d){ return fexp(d*.115129255f); }
/* a -> out. mean = the loudness of the whole file in dB. A quiet minute becomes louder, a loud one softer; it looks 3 seconds back and ahead */
EXPORT(strong) void strong(f *a,int n,f *out,f mean,f low,f mid,f high,f target){
  double W=PI2*80/RATE,s=dsin(W)/1.42,c=dsin(W+1.57079632679489662); biquad(a,n,(1+c)/2,-1-c,(1+c)/2,1+s,-2*c,1-s); peak(a,n,280,.9,low); peak(a,n,3000,.8,mid); peak(a,n,8000,.7,high);
  u m=mark(); int B=n/BL+1; f *p=alloc(B*4+16),*g=alloc(B*4+16); int c_=blocks(a,n,p); for(int b=c_;b<B;b++) p[b]=c_?p[c_-1]:0;
  f floor_=damp(mean-10); floor_*=floor_;
  for(int b=0;b<B;b++){ f sum=0,k=0; for(int d=-30;d<=30;d++){ int q=b+d; if(q<0||q>=B||p[q]<floor_*.3f) continue; f w=1-(d*d)/961.f; sum+=p[q]*w; k+=w; } f l=k>2?fdb(sum/k):mean-10; if(l<mean-10) l=mean-10; f d=(mean-l)*.75f; if(d<-9) d=-9; g[b]=target-mean+d; if(g[b]>45) g[b]=45; }
  static f last[160],what[256]; static int where[256]; f hold=1,back=1-fexp(-1/(.06f*RATE)); double sum=160; int hd=0,tl=0; for(int i=0;i<160;i++) last[i]=1; f *amp=alloc(n*4+16);
  for(int b=0;b<B;b++){ f from=damp(b?.5f*(g[b-1]+g[b]):g[0]),mid_=damp(g[b]),to=damp(b+1<B?.5f*(g[b]+g[b+1]):g[b]); for(int i=0;i<BL;i++){ int j=b*BL+i; if(j>=n) break; f t=(f)i/(BL/2); amp[j]=a[j]*(t<1?from+(mid_-from)*t:mid_+(to-mid_)*(t-1)); } }
  for(int i=0;i<n+160;i++){ f x=i<n?__builtin_fabsf(amp[i]):0,need=x>.9f?.9f/x:1; while(tl>hd&&what[(tl-1)&255]>=need) tl--; where[tl&255]=i; what[tl&255]=need; tl++; if(where[hd&255]<=i-160) hd++; f h=hold+(1-hold)*back,q=what[hd&255]; hold=q<h?q:h; int k=i%160; sum+=hold-last[k]; last[k]=hold; int o=i-159; if(o>=0&&o<n){ f y=amp[o]*(f)(sum/160); out[o]=y>.9f?.9f:y<-.9f?-.9f:y; } }
  release(m); }
EXPORT(testnet) void testnet(const f *spec,f *mask,int len,int fresh){ if(fresh) forget(); net(spec,mask,len); }
