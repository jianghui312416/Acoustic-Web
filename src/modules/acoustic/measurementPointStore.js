import { reactive } from 'vue'

/**
 * 测量航迹点共享状态。
 *
 * 侧栏“测量航迹设置”和地形视图需要读取同一组测量点；放在独立 store 中，
 * 避免再复制一份数组造成编号/表格不同步。点对象结构仍为：
 * { id, lon, lat, depthM }。
 */
export const measurementPointState = reactive({
  points: [],
  activeId: '',
})
