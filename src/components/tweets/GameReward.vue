<script setup lang="ts">
import {computed} from 'vue'
import {useGameSocial} from '@/stores/gameSocial'
import {formatTokenAmount,formatUsd} from '@/utils/format'
import {useStateStore} from '@/stores/common'
const props=defineProps<{postId:string,price?:number}>()
const social=useGameSocial()
const reward=computed(()=>social.states.get(props.postId))
const store=useStateStore()
</script>
<template>
  <el-popover v-if="reward?.enrolled" trigger="click" :persistent="false" popper-class="c-arrow-popper rounded-sm">
    <template #reference>
      <button class="ml-auto h-6 rounded-full px-3 text-white text-sm font-semibold tabular-nums" @click.stop
        :class="reward.isSettled?'bg-grey-light-active':'bg-gradient-primary'">
        {{ formatTokenAmount(Number(reward.amount||0)) }}
        <template v-if="price && store.ethPrice">≈ {{ formatUsd(price*store.ethPrice*Number(reward.amount||0)) }}</template>
        <template v-else>{{ reward.postTick }}</template>
      </button>
    </template>
    <div>{{ $t('postView.author') }} · {{ formatTokenAmount(Number(reward.authorAmount||0)) }}</div>
    <div>{{ $t('postView.curator') }} · {{ formatTokenAmount(Number(reward.curateAmount||0)) }}</div>
  </el-popover>
</template>
