<template>
  <details class="dynamic-analysis-fold">
    <summary>
      <span>📈 动态分析</span>
      <small>{{ dynamicAxisLabel(dynamicState.axis) }}</small>
    </summary>
    <div class="dynamic-analysis-body">
      <label class="dynamic-select">
        <span>动态维度（单选）</span>
        <select v-model="dynamicState.axis" aria-label="动态分析维度">
          <option v-for="item in dynamicAxes" :key="item.id" :value="item.id">{{ item.label }}</option>
        </select>
      </label>

      <div v-if="dynamicState.axis === 'time'" class="dynamic-fields">
        <label>
          <span>起始时间</span>
          <input v-model="dynamicState.timeStart" type="datetime-local" step="3600" aria-label="动态分析起始时间" />
        </label>
        <label>
          <span>结束时间</span>
          <input v-model="dynamicState.timeEnd" type="datetime-local" step="3600" aria-label="动态分析结束时间" />
        </label>
        <label>
          <span>时间间隔</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.timeStepHours" type="number" min="1" max="168" step="1" aria-label="时间间隔（小时）" />
            <em>小时</em>
          </span>
        </label>
      </div>

      <div v-else-if="dynamicState.axis === 'frequency'" class="dynamic-fields">
        <label>
          <span>起始频率</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.freqStart" type="number" min="1" step="1" aria-label="起始频率" />
            <em>Hz</em>
          </span>
        </label>
        <label>
          <span>结束频率</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.freqEnd" type="number" min="1" step="1" aria-label="结束频率" />
            <em>Hz</em>
          </span>
        </label>
        <p class="dynamic-hint">按 1/3 倍频程中心频点取样</p>
      </div>

      <div v-else class="dynamic-fields">
        <label>
          <span>起始深度</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.depthStart" type="number" min="0" step="1" aria-label="起始声源深度" />
            <em>m</em>
          </span>
        </label>
        <label>
          <span>结束深度</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.depthEnd" type="number" min="0" step="1" aria-label="结束声源深度" />
            <em>m</em>
          </span>
        </label>
        <label>
          <span>深度间隔</span>
          <span class="dynamic-inline">
            <input v-model.number="dynamicState.depthStep" type="number" min="1" step="1" aria-label="声源深度间隔" />
            <em>m</em>
          </span>
        </label>
      </div>

      <p class="dynamic-hint">将沿{{ dynamicAxisLabel(dynamicState.axis) }}计算 {{ dynamicPreview.values.length }} 个声场</p>
      <button
        type="button"
        class="dynamic-run-button"
        :disabled="dynamicState.running"
        @click="$emit('run')"
      >
        {{ dynamicState.running ? '动态分析计算中…' : '运行动态分析' }}
      </button>

      <div v-if="dynamicGroups.length" class="dynamic-sliders">
        <div v-for="group in dynamicGroups" :key="group.id" class="dynamic-slider">
          <span class="dynamic-slider-head">
            <span>{{ group.time || '时间未记录' }}{{ group.current ? ' · 当前' : ' · 历史' }} · {{ dynamicAxisLabel(group.axis) }}</span>
            <b>{{ group.labels[group.index] || group.labels[0] || '' }}</b>
          </span>
          <input
            type="range"
            min="0"
            :max="Math.max(0, group.labels.length - 1)"
            step="1"
            :value="group.index"
            :aria-label="`${group.time || '动态声场'} 动态分析滑杆`"
            @input="onGroupSlider(group.id, $event)"
          />
          <span class="dynamic-slider-ends">
            <span>{{ group.labels[0] }}</span>
            <span>{{ group.labels[group.labels.length - 1] }}</span>
          </span>
        </div>
      </div>
    </div>
  </details>
</template>

<script setup>
import { computed } from 'vue'
import {
  DYNAMIC_AXES,
  buildDynamicValues,
  dynamicAnalysisControls,
  dynamicAxisLabel,
} from '@/modules/acoustic/dynamicAnalysisControls.js'
import { dynamicFieldGroups, setDynamicGroupIndex } from '@/modules/acoustic/dynamicFieldGroups.js'

defineEmits(['run'])

const dynamicState = dynamicAnalysisControls
const dynamicAxes = DYNAMIC_AXES
const dynamicPreview = computed(() => buildDynamicValues(dynamicState))
const dynamicGroups = computed(() => dynamicFieldGroups.groups)

function onGroupSlider(id, event) {
  setDynamicGroupIndex(id, Number(event?.target?.value))
}
</script>

<style scoped>
.dynamic-analysis-fold { margin: 2px 0 11px; border: 1px solid #243d51; border-radius: 5px; background: #14283a; }
.dynamic-analysis-fold summary { height: 30px; display: flex; align-items: center; justify-content: space-between; padding: 0 9px; color: #a1bdcb; font-size: 10px; cursor: pointer; list-style: none; }
.dynamic-analysis-fold summary::-webkit-details-marker { display: none; }
.dynamic-analysis-fold summary small { color: #587c91; font-size: 8px; }
.dynamic-analysis-fold[open] summary { margin-bottom: 8px; border-bottom: 1px solid #253e52; }
.dynamic-analysis-body { padding: 0 9px 10px; }
.dynamic-select { display: grid; gap: 6px; margin: 1px 0 9px; color: #789db1; font-size: 10px; }
.dynamic-select select { width: 100%; height: 31px; padding: 0 8px; color: #c5e1ec; border: 1px solid #28465f; border-radius: 5px; background: #182e43; outline: none; font-size: 11px; }
.dynamic-fields { display: grid; gap: 7px; margin: 0 0 9px; }
.dynamic-fields label { display: grid; gap: 5px; min-width: 0; color: #88a8b7; font-size: 10px; }
.dynamic-fields input { width: 100%; min-width: 0; height: 29px; padding: 0 8px; color: #d5ebf3; border: 1px solid #2b4960; border-radius: 4px; background: #172b40; outline: none; font: 10px ui-monospace, monospace; }
.dynamic-fields input:focus { border-color: #3d7895; box-shadow: 0 0 0 1px rgba(61, 120, 149, 0.35); }
.dynamic-fields input::-webkit-inner-spin-button { appearance: none; }
.dynamic-inline { display: flex; align-items: center; gap: 6px; }
.dynamic-inline em { color: #6f90a4; font-size: 9px; font-style: normal; white-space: nowrap; }
.dynamic-hint { margin: 0 0 8px; color: #6f8da0; font-size: 9px; line-height: 1.4; }
.dynamic-run-button { width: 100%; height: 30px; color: #8ee6ff; border: 1px solid #2f6f8f; border-radius: 5px; background: #15374a; cursor: pointer; font-size: 10px; letter-spacing: .3px; }
.dynamic-run-button:hover:not(:disabled) { color: #eaffff; border-color: #3d94bd; background: #1a4960; }
.dynamic-run-button:disabled { opacity: .55; cursor: default; }
.dynamic-sliders { display: grid; gap: 8px; margin-top: 10px; padding-top: 9px; border-top: 1px solid #253e52; }
.dynamic-slider { display: grid; gap: 5px; }
.dynamic-slider-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: #88a8b7; font-size: 9px; }
.dynamic-slider-head b { color: #7bd9f3; font: 10px ui-monospace, monospace; }
.dynamic-slider input[type='range'] { width: 100%; height: 3px; margin: 0; accent-color: #24d2bf; cursor: pointer; }
.dynamic-slider-ends { display: flex; align-items: center; justify-content: space-between; color: #587c91; font: 8px ui-monospace, monospace; }
</style>
