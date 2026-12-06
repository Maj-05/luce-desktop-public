'use strict';
const petRows = [
  ['idle','待机'],['running-right','右跑'],['running-left','左跑'],['waving','挥手'],['jumping','跳跃'],
  ['failed','失败'],['waiting','等待'],['running','处理中'],['review','待审核']
];
function customFrames(rows, timings) {
  const map={};
  for(const [name] of petRows){
    const [source,durations]=timings[name];
    const row=rows[source].length?source:0;
    const columns=rows[row];
    map[name]=[row, columns.map(c=>row===source?durations[c]:timings.idle[1][c]), columns];
  }
  return map;
}
