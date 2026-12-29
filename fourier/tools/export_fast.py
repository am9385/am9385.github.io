# folds the batch norms into the filters and writes every number in the order in which fast.c reads it
import sys,numpy as np,torch
sys.path[:0]=['/home/claude/long/gtcrn']
c={k:v.numpy().astype('f8') for k,v in torch.load('gtcrn/checkpoints/model_trained_on_dns3.tar',map_location='cpu',weights_only=True)['model'].items()}
out=[];put=lambda *a:[out.append(np.asarray(x,'f4').ravel()) for x in a]
def bn(p,w,b):          # w: [out][in][...]
    s=c[p+'.weight']/np.sqrt(c[p+'.running_var']+1e-5);return w*s.reshape(-1,*[1]*(w.ndim-1)),(b-c[p+'.running_mean'])*s+c[p+'.bias']
def gru(p,suf=''):
    # torch order: reset, update, new
    put(c[p+'.weight_ih_l0'+suf],c[p+'.weight_hh_l0'+suf],c[p+'.bias_ih_l0'+suf],c[p+'.bias_hh_l0'+suf])
def conv(p,de,g):
    w=c[p+'.conv.weight'][:,:,0,:]
    if de:                                   # (in, out/g, k) -> [out][in/g][k]
        i,o,k=w.shape;w=w.reshape(g,i//g,o,k).transpose(0,2,1,3).reshape(g*o,i//g,k)
    w,b=bn(p+'.bn',w,c[p+'.conv.bias']);put(w,b)
    if p+'.act.weight' in c:put(c[p+'.act.weight'])
def gt(p,de):
    w=c[p+'.point_conv1.weight'][:,:,0,0];w=w.T if de else w;w,b=bn(p+'.point_bn1',w,c[p+'.point_conv1.bias']);put(w,b,c[p+'.point_act.weight'])
    w=c[p+'.depth_conv.weight'][:,0];w=w if de else w[:,::-1,::-1]      # [ch][delay][f: in(f+1-j)]
    w,b=bn(p+'.depth_bn',w,c[p+'.depth_conv.bias']);put(w,b,c[p+'.depth_act.weight'])
    w=c[p+'.point_conv2.weight'][:,:,0,0];w=w.T if de else w;w,b=bn(p+'.point_bn2',w,c[p+'.point_conv2.bias']);put(w,b)
    gru(p+'.tra.att_gru');put(c[p+'.tra.att_fc.weight'],c[p+'.tra.att_fc.bias'])
def dp(p):
    for r in('rnn1','rnn2'):gru(f'{p}.intra_rnn.{r}');gru(f'{p}.intra_rnn.{r}','_reverse')
    put(c[p+'.intra_fc.weight'],c[p+'.intra_fc.bias'],c[p+'.intra_ln.weight'].T,c[p+'.intra_ln.bias'].T)
    for r in('rnn1','rnn2'):gru(f'{p}.inter_rnn.{r}')
    put(c[p+'.inter_fc.weight'],c[p+'.inter_fc.bias'],c[p+'.inter_ln.weight'].T,c[p+'.inter_ln.bias'].T)
put(c['erb.erb_fc.weight'],c['erb.ierb_fc.weight'])
conv('encoder.en_convs.0',0,1);conv('encoder.en_convs.1',0,2)
for i in(2,3,4):gt(f'encoder.en_convs.{i}',0)
dp('dpgrnn1');dp('dpgrnn2')
for i in(0,1,2):gt(f'decoder.de_convs.{i}',1)
conv('decoder.de_convs.3',1,2);conv('decoder.de_convs.4',1,1)
a=np.concatenate(out);h=a.astype('f2');h.tofile('fast/fast.bin');print(len(a),'numbers',h.nbytes,'bytes','max',np.abs(a).max(),'err',np.abs(h-a).max())
