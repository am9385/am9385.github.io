/* mp3.c: a door to the LAME encoder (LGPL). One channel. Every frame stands alone (no bit reservoir), so that parts
   made on different processor cores can be put one after the other. */
#include <stdlib.h>
#include "lame.h"
static lame_global_flags *g;
__attribute__((export_name("open"))) int open_(int rate,int kbps,int quality){ if(g) lame_close(g); g=lame_init(); lame_set_in_samplerate(g,rate); lame_set_out_samplerate(g,rate); lame_set_num_channels(g,1); lame_set_mode(g,MONO); lame_set_brate(g,kbps); lame_set_VBR(g,vbr_off); lame_set_quality(g,quality); lame_set_bWriteVbrTag(g,0); lame_set_write_id3tag_automatic(g,0); lame_set_disable_reservoir(g,1); return lame_init_params(g); }
__attribute__((export_name("encode"))) int encode(const float *x,int n,unsigned char *out,int size){ return lame_encode_buffer_ieee_float(g,x,x,n,out,size); }
__attribute__((export_name("flush"))) int flush(unsigned char *out,int size){ return lame_encode_flush_nogap(g,out,size); }
__attribute__((export_name("finish"))) int finish(unsigned char *out,int size){ return lame_encode_flush(g,out,size); }
__attribute__((export_name("get"))) void *get(int n){ return malloc(n); }
__attribute__((export_name("put"))) void put(void *p){ free(p); }
/* nothing here reads or writes files */
void __stub(void){}
