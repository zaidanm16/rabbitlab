export interface Product {sku:string;name:string;category:string;description:string;price:number;available:number|null}
export interface Summary {id:string;status:string;updated_at:string;created_at:string;total:number;lines:{sku:string;name:string;quantity:number;unit_price:number}[]}
export interface History {event_type:string;source:string;occurred_at:string;received_at:string;delivery_attempt:number}
export interface Order extends Summary {
  reason:string|null;
  notification:string;
  history:History[];
}
export const rupiah = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
export const date = new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'medium'});
export const clock = new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',timeStyle:'medium'});
export function dateWib(value:string) {return date.format(new Date(value))+' WIB';}
export function timeWib(value:string) {return clock.format(new Date(value))+' WIB';}
export const productImage = (sku:string) => '/assets/'+sku.toLowerCase()+'.webp';
export const statuses: Record<string,string> = {
  RECEIVED:'Pesanan diterima',RESERVED:'Stok diamankan',PAYMENT_REVIEW:'Pembayaran sedang diperiksa',
  COMPENSATING:'Pembayaran ditolak',COMPLETED:'Pesanan selesai',CANCELLED:'Pesanan dibatalkan'
};
export const messages: Record<string,string> = {
  'order.created.v1':'Pesanan diterima','inventory.reserved.v1':'Stok diamankan',
  'inventory.rejected.v1':'Stok tidak cukup','inventory.committed.v1':'Stok dipotong',
  'inventory.released.v1':'Stok dikembalikan','payment.captured.v1':'Pembayaran berhasil',
  'payment.declined.v1':'Pembayaran ditolak','payment.uncertain.v1':'Pembayaran sedang diperiksa',
  'order.completed.v1':'Pesanan selesai','order.cancelled.v1':'Pesanan dibatalkan',
  'notification.delayed.v1':'Notifikasi akan dicoba lagi','notification.delivered.v1':'Notifikasi masuk kotak uji'
};
export class ApiError extends Error {
  status:number;
  constructor(status:number) {super('HTTP '+status);this.status=status;}
}
let session:Promise<void>|undefined;
export function ensureSession() {
  session ??= request('/session',{method:'POST',body:'{}'}).then(() => undefined).catch(error => {session=undefined;throw error;});
  return session;
}
export async function request(path:string,init:RequestInit={}) {
  const headers=new Headers(init.headers);
  if (init.body) headers.set('content-type','application/json');
  const res=await fetch('/api/v1'+path,{...init,headers,credentials:'same-origin',signal:init.signal ?? AbortSignal.timeout(8000)});
  if (res.status===401) session=undefined;
  if (!res.ok && res.status!==304) throw new ApiError(res.status);
  return res;
}
