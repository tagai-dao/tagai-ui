<script setup lang="ts">
import { computed, reactive } from "vue";
type Question = {id:string,prompt:string,options:{value:string,label:string,description?:string}[],allowOther:boolean,multiSelect?:boolean};
const props = defineProps<{questions:Question[]}>();
const emit = defineEmits<{ answer:[answers:{questionId:string,value:string,values?:string[]}[]]; dismiss:[] }>();
const picks = reactive<Record<string,string[]>>({}), other = reactive<Record<string,string>>({});
function toggle(q:Question,value:string) {
  const was = picks[q.id] ?? [];
  picks[q.id] = !q.multiSelect ? [value] : was.includes(value) ? was.filter(v => v !== value) : [...was,value];
  other[q.id] = "";
}
const answers = computed(() => props.questions.map(q => {
  const free = other[q.id]?.trim();
  const values = free ? [free] : picks[q.id] ?? [];
  return {questionId:q.id,value:values.join(", "),...(q.multiSelect ? {values} : {})};
}));
</script>
<template>
  <fieldset v-for="q in questions" :key="q.id">
    <legend>{{ q.prompt }}</legend>
    <label v-for="option in q.options" :key="option.value">
      <input :type="q.multiSelect ? 'checkbox' : 'radio'" :name="q.id" :checked="picks[q.id]?.includes(option.value)" @change="toggle(q,option.value)" />
      {{ option.label }} {{ option.description }}
    </label>
    <input v-if="q.allowOther || !q.options.length" v-model="other[q.id]" aria-label="自定义回答" placeholder="输入回答" @input="picks[q.id]=[]" />
  </fieldset>
  <button @click="emit('dismiss')">取消回答</button>
  <button :disabled="!answers.every(a => a.value)" @click="emit('answer', answers)">提交回答</button>
</template>
